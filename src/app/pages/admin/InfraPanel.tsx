import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react'

import type {
  AdminRepository,
  AdminXaiOverview,
  AdminXaiStatus,
  AdminPageResult,
  InfraApp,
  InfraCost,
  InfraMetrics,
  InfraPoint,
  InfraRange,
  MailDelivery,
  XaiUsage,
} from '../../../features/admin'
import {
  AdminErrorMessage,
  AdminPanelHeading,
  formatCount,
  toAdminError,
  type AdminErrorInfo,
} from './adminShared'

type LoadState<T> = {
  data: T | null
  error: AdminErrorInfo | null
  loading: boolean
}

const emptyState = <T,>(): LoadState<T> => ({ data: null, error: null, loading: true })

/** 화면에 노출하는 기간. BE MetricRange(1h·6h·24h·7d) 중 세 개만 쓴다. */
const RANGES: Array<{ id: InfraRange; label: string }> = [
  { id: '1h', label: '1시간' },
  { id: '24h', label: '1일' },
  { id: '7d', label: '1주일' },
]

const METRICS = [
  { id: 'cpu', label: 'CPU' },
  { id: 'mem', label: '메모리' },
] as const
type TrendMetric = (typeof METRICS)[number]['id']

const DAYS = 30

/** 오류 박스 한 줄. 문제가 있을 때만 만든다. */
type Issue = {
  key: string
  title: string
  detail?: string
  at?: string | null
  action?: { label: string; run: () => void; busy?: boolean }
}

type MailFailures = { failed: AdminPageResult<MailDelivery>; rateLimited: AdminPageResult<MailDelivery> }

/**
 * 관리자 인프라 화면.
 *
 * 한 화면(스크롤 없이)에서 "지금 상태 → 추이·오류 → 비용"을 본다.
 * 기간 선택은 실제로 기간을 받는 /infra/metrics(추이 차트)에만 붙인다.
 */
export function InfraPanel({ repository }: { repository: AdminRepository }) {
  const [range, setRange] = useState<InfraRange>('24h')
  const [reloadKey, setReloadKey] = useState(0)
  const [refreshedAt, setRefreshedAt] = useState(() => new Date())
  const [syncing, setSyncing] = useState(false)
  const [metrics, setMetrics] = useState<LoadState<InfraMetrics>>(emptyState)
  const [cost, setCost] = useState<LoadState<InfraCost>>(emptyState)
  const [app, setApp] = useState<LoadState<InfraApp>>(emptyState)
  const [xai, setXai] = useState<LoadState<AdminXaiOverview>>(emptyState)
  const [xaiStatus, setXaiStatus] = useState<LoadState<AdminXaiStatus>>(emptyState)
  const [xaiUsage, setXaiUsage] = useState<LoadState<XaiUsage>>(emptyState)
  const [mail, setMail] = useState<LoadState<MailFailures>>(emptyState)

  useEffect(() => {
    const controller = new AbortController()
    let ownsRequest = true
    repository.getInfraMetrics({ env: 'prod', range }, controller.signal)
      .then((data) => { if (ownsRequest && !controller.signal.aborted) setMetrics({ data, error: null, loading: false }) })
      .catch((error: unknown) => { if (ownsRequest && !controller.signal.aborted) setMetrics((current) => ({ ...current, error: toAdminError(error), loading: false })) })
    return () => {
      ownsRequest = false
      controller.abort()
    }
  }, [range, reloadKey, repository])

  useEffect(() => {
    const controller = new AbortController()
    const today = localDate(new Date())
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const guard = <T,>(set: (next: LoadState<T> | ((current: LoadState<T>) => LoadState<T>)) => void, promise: Promise<T>) => {
      promise
        .then((data) => { if (!controller.signal.aborted) set({ data, error: null, loading: false }) })
        .catch((error: unknown) => { if (!controller.signal.aborted) set((current) => ({ ...current, error: toAdminError(error), loading: false })) })
    }
    guard(setCost, repository.getInfraCost(controller.signal))
    guard(setApp, repository.getInfraApp(controller.signal))
    guard(setXai, repository.getXaiOverview(controller.signal))
    guard(setXaiStatus, repository.getXaiStatus(controller.signal))
    guard(setXaiUsage, repository.getXaiUsage({ from: shiftIsoDate(today, -(DAYS - 1)), to: today, groupBy: 'FEATURE' }, controller.signal))
    guard(setMail, Promise.all([
      repository.listMailDeliveries({ from: since, status: 'FAILED', size: 5 }, controller.signal),
      repository.listMailDeliveries({ from: since, status: 'RATE_LIMITED', size: 5 }, controller.signal),
    ]).then(([failed, rateLimited]) => ({ failed, rateLimited })))
    return () => controller.abort()
  }, [reloadKey, repository])

  const reload = useCallback(() => {
    setRefreshedAt(new Date())
    setReloadKey((key) => key + 1)
  }, [])

  const syncXai = useCallback(() => {
    setSyncing(true)
    repository.syncXai()
      .catch(() => undefined)
      .finally(() => {
        setSyncing(false)
        reload()
      })
  }, [reload, repository])

  const issues = useMemo(
    () => collectIssues({ app, cost, mail, metrics, syncing, onSyncXai: syncXai, xai, xaiStatus, xaiUsage }),
    [app, cost, mail, metrics, syncing, syncXai, xai, xaiStatus, xaiUsage],
  )
  const forbidden = [metrics, cost, app, xai, xaiStatus, xaiUsage, mail].map((state) => state.error).find((error) => error?.forbidden)

  return (
    <div className="infra-theme flex h-full min-h-0 w-full flex-col gap-3 overflow-y-auto">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3">
        <AdminPanelHeading aside={forbidden ? <div className="overflow-hidden rounded-xl"><AdminErrorMessage error={forbidden} /></div> : undefined} title="인프라" />
        <div className="flex items-center gap-2">
          <span className="type-caption tabular-nums text-[var(--infra-text-3)]">{formatClock(refreshedAt)} 갱신</span>
          <button aria-label="새로고침" className="inline-flex size-8 items-center justify-center rounded-[10px] border border-[var(--infra-line-2)] bg-[var(--infra-paper)] text-[var(--infra-ink)] hover:bg-[var(--infra-fill)]" onClick={reload} type="button">
            <RefreshCw aria-hidden="true" size={14} />
          </button>
        </div>
      </div>

      <NowStrip app={app} metrics={metrics} />

      <div className="flex shrink-0 flex-wrap gap-3">
        <TrendCard metrics={metrics} onRangeChange={(next) => { setMetrics(emptyState()); setRange(next) }} range={range} />
        <IssueBox issues={issues} loading={[metrics, cost, app, xai, xaiStatus, xaiUsage, mail].some((state) => state.loading)} />
      </div>

      <CostCard cost={cost} xai={xai} xaiUsage={xaiUsage} />
    </div>
  )
}

/* ───────────────────────── 지금 상태 ───────────────────────── */

function NowStrip({ app, metrics }: { app: LoadState<InfraApp>; metrics: LoadState<InfraMetrics> }) {
  const latest = metrics.data?.available ? metrics.data.latest : undefined
  const statusFailures = (metrics.data?.series?.status ?? []).filter((point) => (point.v ?? 0) > 0).length
  const http = app.data?.available ? app.data.http : undefined
  const errorRate = http && http.requestCount > 0 ? (http.serverErrorCount / http.requestCount) * 100 : null
  const items = [
    { label: 'CPU', value: formatNumber(latest?.cpu), unit: latest?.cpu == null ? '' : '%', sub: '현재' },
    { label: '메모리', value: formatNumber(latest?.mem), unit: latest?.mem == null ? '' : '%', sub: '현재' },
    { label: '디스크', value: formatNumber(latest?.disk), unit: latest?.disk == null ? '' : '%', sub: '현재' },
    { label: '상태 검사', value: latest?.status == null ? '-' : latest.status > 0 ? '실패' : '정상', unit: '', sub: metrics.data?.series ? `실패 ${formatCount(statusFailures)}회` : '' },
    { label: '5xx 오류', value: http ? formatCount(http.serverErrorCount) : '-', unit: http ? '건' : '', sub: errorRate == null ? '' : `${errorRate.toFixed(2)}% · 서버 시작 후` },
  ]
  return (
    <section aria-label="지금 상태" className="grid shrink-0 grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5">
      {items.map((item) => (
        <div className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-[var(--infra-paper)] px-3.5 py-3" key={item.label}>
          <span className="truncate type-caption font-semibold text-[var(--infra-text-3)]">{item.label}</span>
          <span className="flex items-baseline gap-0.5 whitespace-nowrap tabular-nums">
            <strong className="type-metric-compact font-extrabold tracking-tight">{item.value}</strong>
            {item.unit ? <span className="type-caption font-bold text-[var(--infra-text-2)]">{item.unit}</span> : null}
          </span>
          <span className="truncate type-micro tabular-nums text-[var(--infra-text-3)]">{item.sub || '\u00a0'}</span>
        </div>
      ))}
    </section>
  )
}

/* ───────────────────────── 리소스 추이 ───────────────────────── */

function TrendCard({ metrics, onRangeChange, range }: { metrics: LoadState<InfraMetrics>; onRangeChange: (range: InfraRange) => void; range: InfraRange }) {
  const [metric, setMetric] = useState<TrendMetric>('cpu')
  const data = metrics.data?.available ? metrics.data : null
  const points = (data?.series?.[metric] ?? []).filter((point): point is InfraPoint & { v: number } => point.v != null && Number.isFinite(point.v))
  const values = points.map((point) => point.v)
  const peak = (id: TrendMetric) => {
    const series = (data?.series?.[id] ?? []).map((point) => point.v).filter((value): value is number => value != null && Number.isFinite(value))
    return series.length ? `최고 ${Math.max(...series).toFixed(1)}%` : '-'
  }
  const top = niceTop(values.length ? Math.max(...values) : 0)
  const width = 600
  const height = 150
  const line = values.map((value, index) => `${values.length === 1 ? width : ((index / (values.length - 1)) * width).toFixed(1)},${(height - (value / top) * (height - 4)).toFixed(1)}`).join(' ')
  const ticks = [top, top * 0.75, top * 0.5, top * 0.25, 0]
  const xLabels = axisLabels(points.map((point) => point.t), range)
  const tabsId = 'infra-trend'
  return (
    <section aria-label="리소스 추이" className="flex min-w-0 flex-[2_1_540px] flex-col gap-2.5 rounded-2xl bg-[var(--infra-paper)] px-[18px] pt-3.5 pb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div aria-label="리소스 지표" className="flex gap-1" role="tablist">
          {METRICS.map((item) => {
            const selected = metric === item.id
            return (
              <button aria-controls={`${tabsId}-panel`} aria-selected={selected} className={`flex flex-col items-start rounded-t-md border-b-2 px-3 pt-1.5 pb-1 ${selected ? 'border-[var(--infra-accent)]' : 'border-transparent hover:bg-[var(--infra-fill)]'}`} id={`${tabsId}-${item.id}`} key={item.id} onClick={() => setMetric(item.id)} role="tab" type="button">
                <span className={`type-caption font-semibold ${selected ? '' : 'text-[var(--infra-text-3)]'}`}>{item.label}</span>
                <span className={`type-body font-extrabold tabular-nums ${selected ? '' : 'text-[var(--infra-text-2)]'}`}>{peak(item.id)}</span>
              </button>
            )
          })}
        </div>
        <Segmented ariaLabel="조회 기간" onChange={onRangeChange} options={RANGES} value={range} />
      </div>
      <div aria-labelledby={`${tabsId}-${metric}`} className="relative h-[168px]" id={`${tabsId}-panel`} role="tabpanel">
        {metrics.loading ? <p className="grid h-full place-items-center type-caption text-[var(--infra-text-3)]" role="status">불러오는 중입니다.</p> : values.length === 0 ? <p className="grid h-full place-items-center type-caption text-[var(--infra-text-3)]" role="status">표시할 지표가 없습니다.</p> : (
          <>
            <div aria-hidden="true" className="absolute inset-0 bottom-[18px] left-[34px] flex flex-col justify-between">
              {ticks.map((tick) => (
                <div className="relative h-0 border-t border-dashed border-[var(--infra-line-2)]" key={tick}>
                  <span className="absolute -top-[7px] -left-[34px] w-7 text-right type-micro type-graph-label tabular-nums text-[var(--infra-text-3)]">{Math.round(tick)}%</span>
                </div>
              ))}
            </div>
            <svg aria-label={`${METRICS.find((item) => item.id === metric)?.label} 추이 그래프`} className="absolute top-0 left-[34px] h-[150px] w-[calc(100%-34px)]" preserveAspectRatio="none" role="img" viewBox={`0 0 ${width} ${height}`}>
              <polygon points={`${line} ${width},${height} 0,${height}`} style={{ fill: 'var(--infra-accent-soft)' }} />
              <polyline fill="none" points={line} strokeLinejoin="round" strokeWidth="2" style={{ stroke: 'var(--infra-accent)' }} vectorEffect="non-scaling-stroke" />
            </svg>
            <div aria-hidden="true" className="absolute right-0 bottom-0 left-[34px] flex justify-between type-micro type-graph-label tabular-nums text-[var(--infra-text-3)]">
              {xLabels.map((label, index) => <span key={`${label}-${index}`}>{label}</span>)}
            </div>
          </>
        )}
      </div>
    </section>
  )
}

function Segmented<T extends string>({ ariaLabel, onChange, options, value }: { ariaLabel: string; onChange: (value: T) => void; options: Array<{ id: T; label: string }>; value: T }) {
  const move = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = options.findIndex((option) => option.id === value)
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = options[(index + step + options.length) % options.length]
    onChange(next.id)
    const group = event.currentTarget.parentElement
    requestAnimationFrame(() => group?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus())
  }
  return (
    <div aria-label={ariaLabel} className="inline-flex h-7 gap-0.5 rounded-lg bg-[var(--infra-fill)] p-0.5" role="radiogroup">
      {options.map((option) => {
        const checked = option.id === value
        return (
          <button aria-checked={checked} className={`h-6 rounded-md px-3 type-caption font-semibold ${checked ? 'bg-[var(--infra-ink)] text-[var(--infra-paper)]' : 'text-[var(--infra-text-3)] hover:text-[var(--infra-ink)]'}`} key={option.id} onClick={() => onChange(option.id)} onKeyDown={move} role="radio" tabIndex={checked ? 0 : -1} type="button">
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/* ───────────────────────── 오류 ───────────────────────── */

function IssueBox({ issues, loading }: { issues: Issue[]; loading: boolean }) {
  return (
    <section aria-labelledby="infra-issues-title" className="flex min-w-0 flex-[1_1_300px] flex-col gap-2 rounded-2xl bg-[var(--infra-paper)] px-[18px] py-3.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 type-section-title font-bold" id="infra-issues-title">
          오류
          <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 type-micro font-extrabold tabular-nums ${issues.length ? 'bg-[var(--infra-ink)] text-[var(--infra-paper)]' : 'bg-[var(--infra-line)] text-[var(--infra-text-3)]'}`}>{issues.length}</span>
        </h2>
        <span className="type-micro text-[var(--infra-text-3)]">최근 24시간</span>
      </div>
      {issues.length ? (
        <ul className="flex min-h-0 flex-col gap-1.5 overflow-auto">
          {issues.map((issue) => (
            <li className="flex flex-col gap-0.5 rounded-[10px] bg-[var(--infra-fill)] px-3 py-2.5" key={issue.key}>
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[var(--infra-accent)]" />
                <strong className="type-control font-bold">{issue.title}</strong>
                {issue.at ? <time className="ml-auto type-micro tabular-nums text-[var(--infra-text-3)]" dateTime={issue.at}>{formatClock(new Date(issue.at))}</time> : null}
              </div>
              {issue.detail ? <span className="pl-3.5 type-caption text-[var(--infra-text-2)]">{issue.detail}</span> : null}
              {issue.action ? <button className="self-start pl-3.5 type-caption font-semibold underline underline-offset-2 disabled:opacity-60" disabled={issue.action.busy} onClick={issue.action.run} type="button">{issue.action.busy ? '동기화 중…' : issue.action.label}</button> : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid min-h-[120px] flex-1 place-items-center rounded-[10px] bg-[var(--infra-fill)] type-control text-[var(--infra-text-3)]" role="status">
          {loading ? '확인 중입니다.' : '확인할 오류가 없습니다'}
        </div>
      )}
    </section>
  )
}

function collectIssues({ app, cost, mail, metrics, onSyncXai, syncing, xai, xaiStatus, xaiUsage }: {
  app: LoadState<InfraApp>
  cost: LoadState<InfraCost>
  mail: LoadState<MailFailures>
  metrics: LoadState<InfraMetrics>
  onSyncXai: () => void
  syncing: boolean
  xai: LoadState<AdminXaiOverview>
  xaiStatus: LoadState<AdminXaiStatus>
  xaiUsage: LoadState<XaiUsage>
}): Issue[] {
  const issues: Issue[] = []
  const requestFailed = (key: string, title: string, error: AdminErrorInfo | null) => {
    if (error && !error.forbidden) issues.push({ key, title, detail: error.message })
  }

  requestFailed('metrics-error', '서버 지표 조회 실패', metrics.error)
  if (metrics.data && !metrics.data.available && metrics.data.reason !== 'DISABLED') issues.push({ key: 'metrics-unavailable', title: '서버 지표 조회 실패', detail: 'CloudWatch 응답 없음' })
  if (metrics.data?.stale) issues.push({ key: 'metrics-stale', title: '서버 지표 지연', detail: 'CloudWatch 응답 실패 · 마지막 성공값 표시 중' })

  requestFailed('app-error', '애플리케이션 지표 조회 실패', app.error)
  if (app.data?.available && app.data.aiService.status !== 'UP') issues.push({ key: 'ai-service', title: 'AI 서비스 응답 없음', at: app.data.aiService.checkedAt })

  const status = xaiStatus.data
  if (status?.lastFailureAt && (!status.lastSuccessfulSyncAt || status.lastFailureAt > status.lastSuccessfulSyncAt)) {
    const kind = status.recentErrorClassification === 'CONFIGURATION_ERROR' ? '설정 오류' : '일시 오류'
    issues.push({
      key: 'xai-sync',
      title: 'xAI 연동 실패',
      at: status.lastFailureAt,
      detail: status.lastSuccessfulSyncAt ? `${kind} · 마지막 성공 ${formatClock(new Date(status.lastSuccessfulSyncAt))}` : kind,
      action: { label: '다시 동기화', run: onSyncXai, busy: syncing },
    })
  }
  requestFailed('xai-status-error', 'xAI 상태 조회 실패', xaiStatus.error)
  requestFailed('xai-error', 'xAI 잔액 조회 실패', xai.error)
  requestFailed('xai-usage-error', 'xAI 사용량 조회 실패', xaiUsage.error)

  requestFailed('cost-error', 'AWS 비용 조회 실패', cost.error)
  if (cost.data && !cost.data.available && cost.data.reason !== 'DISABLED') issues.push({ key: 'cost-unavailable', title: 'AWS 비용 조회 실패', detail: 'Cost Explorer 응답 없음' })
  if (cost.data?.stale) issues.push({ key: 'cost-stale', title: 'AWS 비용 지연', detail: 'Cost Explorer 응답 실패 · 마지막 성공값 표시 중', at: cost.data.updatedAt })

  requestFailed('mail-error', '메일 발송 이력 조회 실패', mail.error)
  const mailIssue = (key: string, label: string, page: AdminPageResult<MailDelivery> | undefined) => {
    if (!page || page.totalElements === 0) return
    const latest = page.items[0]
    issues.push({
      key,
      title: `${label} ${formatCount(page.totalElements)}건`,
      at: latest?.createdAt,
      detail: latest ? [mailTypeLabel(latest.type), latest.errorSummary].filter(Boolean).join(' · ') : undefined,
    })
  }
  mailIssue('mail-failed', '메일 발송 실패', mail.data?.failed)
  mailIssue('mail-rate-limited', '메일 발송 제한', mail.data?.rateLimited)

  return issues
}

/* ───────────────────────── 비용 ───────────────────────── */

function CostCard({ cost, xai, xaiUsage }: { cost: LoadState<InfraCost>; xai: LoadState<AdminXaiOverview>; xaiUsage: LoadState<XaiUsage> }) {
  const today = localDate(new Date())
  const currency = cost.data?.currency ?? 'USD'
  const days = useMemo(() => {
    const aws = new Map((cost.data?.available ? cost.data.daily ?? [] : []).map((day) => [day.date, day.total]))
    const xaiByDate = new Map<string, number>()
    for (const item of xaiUsage.data?.items ?? []) {
      const amount = toNumber(item.costUsd)
      if (amount != null) xaiByDate.set(item.date, (xaiByDate.get(item.date) ?? 0) + amount)
    }
    return Array.from({ length: DAYS }, (_, index) => {
      const date = shiftIsoDate(today, index - (DAYS - 1))
      return { date, aws: aws.get(date) ?? null, xai: xaiByDate.get(date) ?? null }
    })
  }, [cost.data, today, xaiUsage.data])
  const lastWithData = [...days].reverse().find((day) => (day.aws ?? 0) + (day.xai ?? 0) > 0)?.date ?? days[days.length - 1].date
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const selected = days.find((day) => day.date === (selectedDate ?? lastWithData)) ?? days[days.length - 1]
  const maximum = Math.max(0.01, ...days.map((day) => (day.aws ?? 0) + (day.xai ?? 0)))
  const scale = (value: number | null) => (value == null || value <= 0 ? 0 : Math.max(1, Math.round((value / maximum) * 116)))

  const topFeatures = (xaiUsage.data?.items ?? [])
    .filter((item) => item.date === selected.date)
    .map((item) => ({ name: featureLabel(item.group), amount: toNumber(item.costUsd) ?? 0 }))
    .filter((item) => item.amount > 0)
    .sort((left, right) => right.amount - left.amount)
    .slice(0, 3)

  const awsMonth = cost.data?.available ? cost.data.monthToDate?.total ?? null : null
  const xaiMonth = xai.data?.available ? toNumber(xai.data.currentMonthCostUsd) : null
  const monthTotal = awsMonth == null && xaiMonth == null ? null : (awsMonth ?? 0) + (xaiMonth ?? 0)
  const awsShare = monthTotal ? Math.round(((awsMonth ?? 0) / monthTotal) * 100) : 0
  const balance = xai.data?.available ? toNumber(xai.data.prepaidAvailableUsd) ?? toNumber(xai.data.totalAvailableUsd) : null
  const monthLabel = `${Number(today.slice(5, 7))}월 비용`

  return (
    <section aria-labelledby="infra-cost-title" className="flex min-h-0 flex-1 flex-wrap gap-x-6 gap-y-3.5 rounded-2xl bg-[var(--infra-paper)] px-[18px] py-3.5">
      <div className="flex min-w-0 flex-[3_1_480px] flex-col gap-2">
        <h2 className="type-section-title font-bold" id="infra-cost-title">일별 비용 · 최근 30일</h2>
        <div className="mt-auto flex flex-col gap-2">
          <div className="grid h-[120px] grid-cols-[repeat(30,minmax(0,1fr))] items-end gap-[3px] border-b border-[var(--infra-line-2)]">
            {days.map((day) => {
              const isSelected = day.date === selected.date
              return (
                <button aria-label={`${day.date} AWS ${day.aws == null ? '미확인' : formatMoney(day.aws, currency)}, xAI ${day.xai == null ? '미확인' : formatMoney(day.xai, 'USD')}`} aria-pressed={isSelected} className={`flex h-full min-w-0 flex-col justify-end rounded-t-[3px] ${isSelected ? 'bg-[var(--infra-accent-soft)]' : ''}`} data-chart-date={day.date} key={day.date} onClick={() => setSelectedDate(day.date)} type="button">
                  <span className="block rounded-t-[2px]" style={{ height: scale(day.xai), background: isSelected ? 'rgb(var(--infra-accent-rgb) / 0.45)' : 'var(--infra-sub)' }} />
                  <span className="block" style={{ height: scale(day.aws), background: isSelected ? 'var(--infra-accent)' : 'var(--infra-ink)' }} />
                </button>
              )
            })}
          </div>
          <div aria-hidden="true" className="flex justify-between type-micro type-graph-label tabular-nums text-[var(--infra-text-3)]">
            {[0, 7, 14, 21, DAYS - 1].map((index) => <span key={index}>{formatMonthDay(days[index].date)}</span>)}
          </div>
        </div>
      </div>

      <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-2 border-l border-[var(--infra-line)] pl-6">
        <div className="flex flex-col">
          <span className="type-caption font-semibold tabular-nums text-[var(--infra-text-3)]">{formatMonthDay(selected.date)}</span>
          <strong className="type-metric-compact font-extrabold tracking-tight tabular-nums">{selected.aws == null && selected.xai == null ? '-' : formatMoney((selected.aws ?? 0) + (selected.xai ?? 0), currency)}</strong>
          <span className="type-caption tabular-nums">AWS {selected.aws == null ? '-' : formatMoney(selected.aws, currency)} · xAI {selected.xai == null ? '-' : formatMoney(selected.xai, 'USD')}</span>
        </div>
        <div className="flex flex-col gap-1.5 border-t border-[var(--infra-line)] pt-2">
          <span className="type-micro font-semibold text-[var(--infra-text-3)]">xAI 상위 기능</span>
          {topFeatures.length ? topFeatures.map((feature) => (
            <div className="flex justify-between gap-2 type-caption tabular-nums" key={feature.name}><span>{feature.name}</span><b>{formatMoney(feature.amount, 'USD')}</b></div>
          )) : <span className="type-caption text-[var(--infra-text-3)]">-</span>}
        </div>
      </div>

      <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-1.5 border-l border-[var(--infra-line)] pl-6">
        <span className="type-caption font-semibold text-[var(--infra-text-3)]">{monthLabel}</span>
        <strong className="type-metric-compact font-extrabold tracking-tight tabular-nums">{monthTotal == null ? '-' : formatMoney(monthTotal, currency)}</strong>
        <div aria-hidden="true" className="flex h-1.5 overflow-hidden rounded-full bg-[var(--infra-line)]">
          <span className="block h-full bg-[var(--infra-ink)]" style={{ width: `${awsShare}%` }} />
          <span className="block h-full bg-[var(--infra-sub)]" style={{ width: `${monthTotal ? 100 - awsShare : 0}%` }} />
        </div>
        <dl className="flex flex-col gap-0.5 type-caption tabular-nums">
          <div className="flex justify-between"><dt className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-[2px] bg-[var(--infra-ink)]" />AWS</dt><dd className="font-bold">{awsMonth == null ? '-' : formatMoney(awsMonth, currency)}</dd></div>
          <div className="flex justify-between"><dt className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-[2px] bg-[var(--infra-sub)]" />xAI</dt><dd className="font-bold">{xaiMonth == null ? '-' : formatMoney(xaiMonth, 'USD')}</dd></div>
        </dl>
        <div className="mt-auto flex items-baseline justify-between border-t border-[var(--infra-line)] pt-2 type-caption tabular-nums">
          <span className="font-semibold text-[var(--infra-text-3)]">xAI 잔액</span>
          <b className="type-body">{balance == null ? '-' : formatMoney(balance, 'USD')}</b>
        </div>
      </div>
    </section>
  )
}

/* ───────────────────────── helpers ───────────────────────── */

const FEATURE_LABELS: Record<string, string> = {
  TURN: '수업 대화',
  DOC_CHAT: '자료 질문',
  GRADE: '채점',
  QUIZ_ASSESSMENT: '퀴즈 평가',
  DIAGNOSIS: '진단',
  REPORT: '리포트',
  EXAM_DRAFT: '시험 초안',
  OUTLINE: '개요 생성',
  CAPTIONS: '자막',
  CRITERIA: '평가 기준',
  EXTRACT: '자료 추출',
}

function featureLabel(group: string) {
  return FEATURE_LABELS[group] ?? group
}

const MAIL_TYPE_LABELS: Record<string, string> = {
  PASSWORD_RESET: '비밀번호 재설정',
  EMAIL_VERIFY: '이메일 인증',
  NOTIFICATION: '알림',
  TEST: '테스트',
  GUARDIAN_TEAM_NOTICE: '보호자 팀 안내',
}

function mailTypeLabel(type: string) {
  return MAIL_TYPE_LABELS[type] ?? type
}

function niceTop(maximum: number) {
  if (maximum <= 20) return 20
  if (maximum <= 50) return 50
  return 100
}

function axisLabels(times: string[], range: InfraRange) {
  if (times.length === 0) return []
  const first = new Date(times[0]).getTime()
  const last = new Date(times[times.length - 1]).getTime()
  return [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const at = new Date(first + (last - first) * ratio)
    return range === '7d' ? formatMonthDay(localDate(at)) : formatClock(at)
  })
}

function toNumber(value: string | number | null | undefined) {
  if (value == null || value === '') return null
  const amount = Number(value)
  return Number.isFinite(amount) ? amount : null
}

function formatNumber(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? '-' : value.toFixed(1)
}

function formatMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat('en-US', { currency, style: 'currency' }).format(value)
  } catch {
    return `${currency} ${value.toFixed(2)}`
  }
}

function formatClock(value: Date) {
  return new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', hour12: false, minute: '2-digit', timeZone: 'Asia/Seoul' }).format(value)
}

function formatMonthDay(value: string) {
  const [, month, day] = value.split('-')
  return `${Number(month)}/${Number(day)}`
}

function localDate(value: Date) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(value)
}

function shiftIsoDate(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
