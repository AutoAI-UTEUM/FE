import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AdminPageResult, AdminRepository, AdminXaiOverview, AdminXaiStatus, InfraApp, InfraCost, InfraMetrics, MailDelivery, XaiUsage } from '../../../features/admin'
import { ApiClientError } from '../../../shared/api'
import { TestAuthProvider } from '../../../test/TestAuthProvider'
import { InfraPanel } from './InfraPanel'

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  // KST 2026-09-01 12:00 — 픽스처의 8월 말 비용이 최근 30일 안에 들어온다.
  vi.setSystemTime(new Date('2026-09-01T03:00:00Z'))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const metrics: InfraMetrics = {
  available: true,
  env: 'prod',
  from: '2026-09-01T00:00:00Z',
  latest: { cpu: 82.4, disk: 41.3, mem: 90.1, status: 0 },
  periodSeconds: 300,
  range: '24h',
  series: {
    cpu: points(40, 82.4),
    disk: points(32, 41.3),
    mem: points(70, 90.1),
    netIn: points(1024, 2 * 1024 * 1024),
    netOut: points(2048, 4 * 1024 * 1024),
    status: points(0, 0),
  },
  to: '2026-09-01T01:00:00Z',
}

const cost: InfraCost = {
  available: true,
  currency: 'USD',
  daily: [
    { date: '2026-08-24', total: 1.25 },
    { date: '2026-08-25', total: 1.5 },
    { date: '2026-08-31', total: 2.25 },
  ],
  monthToDate: {
    byService: [{ amount: 30, service: 'Amazon Elastic Compute Cloud' }],
    total: 42.75,
  },
  note: '어제까지 확정치',
  updatedAt: '2026-09-01T00:30:00Z',
}

const app: InfraApp = {
  aiService: { checkedAt: '2026-09-01T00:59:00Z', status: 'UP' },
  available: true,
  db: { activeConnections: 3, idleConnections: 7, maxConnections: 10 },
  http: { averageResponseTimeMs: 31.4, requestCount: 100, serverErrorCount: 2 },
  jvm: {
    gcCount: 8,
    heapCommittedBytes: 400 * 1024 * 1024,
    heapMaxBytes: 512 * 1024 * 1024,
    heapUsedBytes: 256 * 1024 * 1024,
    liveThreads: 42,
  },
  uptimeSeconds: 3 * 86400 + 4 * 3600 + 12 * 60,
}

const xai: AdminXaiOverview = {
  available: true,
  averageDailyCost7d: '1.25',
  costSource: null,
  currentMonthCostUsd: '12.50',
  fetchedAt: '2026-09-01T00:30:00Z',
  lastSuccessfulSyncAt: '2026-09-01T00:30:00Z',
  postpaidLimitUsd: null,
  postpaidRemainingUsd: null,
  postpaidUsedUsd: null,
  prepaidAvailableUsd: null,
  prepaidBalanceUsd: null,
  prepaidUsedThisPeriodUsd: null,
  projectedDepletionAt: null,
  riskLevel: null,
  stale: false,
  totalAvailableUsd: null,
}

const xaiStatus: AdminXaiStatus = {
  available: true,
  lastFailureAt: null,
  lastSuccessfulSyncAt: '2026-09-01T00:30:00Z',
  recentErrorClassification: null,
}

const xaiUsage: XaiUsage = {
  from: '2026-08-03',
  groupBy: 'FEATURE',
  items: [
    { callCount: 10, costUsd: '3.00', date: '2026-08-31', group: 'TURN', tokenCount: 1000 },
    { callCount: 4, costUsd: '1.50', date: '2026-08-31', group: 'DOC_CHAT', tokenCount: 400 },
    { callCount: 2, costUsd: null, date: '2026-08-31', group: 'REPORT', tokenCount: 200 },
  ],
  to: '2026-09-01',
  unknownCostCalls: 2,
}

const emptyMail: AdminPageResult<MailDelivery> = { items: [], page: 0, size: 5, totalElements: 0, totalPages: 0 }

function points(first: number, second: number) {
  return [
    { t: '2026-09-01T00:00:00Z', v: first },
    { t: '2026-09-01T01:00:00Z', v: second },
  ]
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((next) => { resolve = next })
  return { promise, resolve }
}

function createRepository(overrides: Partial<AdminRepository> = {}) {
  return {
    getInfraApp: vi.fn().mockResolvedValue(app),
    getInfraCost: vi.fn().mockResolvedValue(cost),
    getInfraMetrics: vi.fn().mockResolvedValue(metrics),
    getXaiOverview: vi.fn().mockResolvedValue(xai),
    getAiUsageSummary: vi.fn().mockResolvedValue({ daily: [{ date: '2026-09-01', callCount: 5, successCount: 4, failCount: 1, inputTokens: 10, outputTokens: 20, reasoningTokens: 0 }], features: [{ feature: 'TURN', callCount: 5, inputTokens: 10, outputTokens: 20, reasoningTokens: 0 }] }),
    getAiUsageUsers: vi.fn().mockResolvedValue([{ userId: 1, name: '학습자', email: 'learner@example.com', status: 'ACTIVE', callCount: 5, inputTokens: 10, outputTokens: 20, reasoningTokens: 0 }]),
    getXaiStatus: vi.fn().mockResolvedValue(xaiStatus),
    getXaiUsage: vi.fn().mockResolvedValue(xaiUsage),
    listMailDeliveries: vi.fn().mockResolvedValue(emptyMail),
    syncXai: vi.fn().mockResolvedValue(xai),
    ...overrides,
  } as unknown as AdminRepository
}

function renderPanel(repository = createRepository()) {
  return {
    repository,
    ...render(
      <TestAuthProvider>
        <MemoryRouter><InfraPanel repository={repository} /></MemoryRouter>
      </TestAuthProvider>,
    ),
  }
}

describe('InfraPanel', () => {
  it('shows the current state strip from metrics and application data', async () => {
    renderPanel()
    const strip = await screen.findByRole('region', { name: '지금 상태' })
    expect(await within(strip).findByText('82.4')).toBeInTheDocument()
    expect(within(strip).getByText('90.1')).toBeInTheDocument()
    expect(within(strip).getByText('41.3')).toBeInTheDocument()
    expect(within(strip).getByText('정상')).toBeInTheDocument()
    expect(within(strip).getByText('2.00% · 서버 시작 후')).toBeInTheDocument()
    expect(screen.queryByLabelText('환경')).not.toBeInTheDocument()
  })

  it('requests production metrics and changes only the trend range', async () => {
    const repository = createRepository()
    renderPanel(repository)
    await screen.findByText('82.4')
    expect(repository.getInfraMetrics).toHaveBeenCalledWith({ env: 'prod', range: '24h' }, expect.any(AbortSignal))

    fireEvent.click(screen.getByRole('radio', { name: '1주일' }))
    await waitFor(() => expect(repository.getInfraMetrics).toHaveBeenLastCalledWith({ env: 'prod', range: '7d' }, expect.any(AbortSignal)))
    expect(repository.getInfraCost).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('radio', { name: '1주일' })).toHaveAttribute('aria-checked', 'true')
  })

  it('switches the trend chart between CPU and memory', async () => {
    renderPanel()
    expect(await screen.findByRole('img', { name: 'CPU 추이 그래프' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: /메모리/ }))
    expect(screen.getByRole('img', { name: '메모리 추이 그래프' })).toBeInTheDocument()
  })

  it('shows an empty error box when nothing needs attention', async () => {
    renderPanel()
    expect(await screen.findByText('확인할 오류가 없습니다')).toBeInTheDocument()
  })

  it('lists an xAI sync failure and retries the sync from the error box', async () => {
    const repository = createRepository({
      getXaiStatus: vi.fn().mockResolvedValue({ ...xaiStatus, lastFailureAt: '2026-09-01T02:20:00Z', recentErrorClassification: 'TEMPORARY_FAILURE' }),
    })
    renderPanel(repository)
    const box = await screen.findByRole('region', { name: /오류/ })
    expect(await within(box).findByText('xAI 연동 실패')).toBeInTheDocument()
    fireEvent.click(within(box).getByRole('button', { name: '다시 동기화' }))
    await waitFor(() => expect(repository.syncXai).toHaveBeenCalledTimes(1))
  })

  it('counts failed and rate-limited mail from the last 24 hours', async () => {
    const failed: AdminPageResult<MailDelivery> = {
      items: [{ attemptCount: 3, createdAt: '2026-09-01T02:02:00Z', errorSummary: 'SES 오류', id: 1, providerMessageId: null, recipient: 'a@example.com', sentAt: null, status: 'FAILED', subject: '인증', type: 'EMAIL_VERIFY' }],
      page: 0, size: 5, totalElements: 2, totalPages: 1,
    }
    const listMailDeliveries = vi.fn((filters: { status?: string }) => Promise.resolve(filters.status === 'FAILED' ? failed : emptyMail))
    renderPanel(createRepository({ listMailDeliveries }))
    expect(await screen.findByText('메일 발송 실패 2건')).toBeInTheDocument()
    expect(screen.getByText('이메일 인증 · SES 오류')).toBeInTheDocument()
    expect(screen.queryByText(/메일 발송 제한/)).not.toBeInTheDocument()
    expect(listMailDeliveries).toHaveBeenCalledWith(expect.objectContaining({ from: expect.stringMatching(/^2026-08-31T03:00/), status: 'FAILED' }), expect.any(AbortSignal))
  })

  it('puts request failures in the error box', async () => {
    renderPanel(createRepository({ getInfraCost: vi.fn().mockRejectedValue(new Error('Cost Explorer 오류')) }))
    expect(await screen.findByText('AWS 비용 조회 실패')).toBeInTheDocument()
    expect(screen.getByText('Cost Explorer 오류')).toBeInTheDocument()
  })

  it('uses the shared administrator re-login error for 403 responses', async () => {
    renderPanel(createRepository({
      getInfraMetrics: vi.fn().mockRejectedValue(new ApiClientError({ code: 'FORBIDDEN', message: '접근 권한이 없습니다.', status: 403 })),
    }))
    expect(await screen.findByText(/관리자 권한이 변경되었어요/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '다시 로그인' })).toBeInTheDocument()
  })

  it('draws 30 daily cost slots and shows the selected day breakdown', async () => {
    const { container } = renderPanel()
    await screen.findByText('82.4')
    await waitFor(() => expect(container.querySelectorAll('[data-chart-date]')).toHaveLength(30))
    // 기본 선택은 데이터가 있는 마지막 날(8/31): AWS 2.25 + xAI 4.50
    expect(await screen.findByText('$6.75')).toBeInTheDocument()
    expect(screen.getByText('수업 대화')).toBeInTheDocument()
    expect(screen.getByText('자료 질문')).toBeInTheDocument()

    fireEvent.click(container.querySelector('[data-chart-date="2026-08-24"]')!)
    expect(screen.getByText('AWS $1.25 · xAI -')).toBeInTheDocument()
  })

  it('sums the month cost from AWS month-to-date and xAI current month cost', async () => {
    renderPanel()
    expect(await screen.findByText('$55.25')).toBeInTheDocument()
  })

  it('keeps an unavailable AWS month-to-date cost unknown instead of showing zero', async () => {
    renderPanel(createRepository({
      getInfraCost: vi.fn().mockResolvedValue({ ...cost, available: false, reason: 'DISABLED' }),
      getXaiOverview: vi.fn().mockResolvedValue({ ...xai, available: false }),
    }))
    await screen.findByText('82.4')
    const month = (await screen.findByText('9월 비용')).parentElement!
    expect(within(month).getAllByText('-').length).toBeGreaterThan(0)
  })

  it('ignores a late metrics response owned by an aborted selection', async () => {
    const firstMetrics = deferred<InfraMetrics>()
    const nextMetrics = deferred<InfraMetrics>()
    const getInfraMetrics = vi.fn()
      .mockReturnValueOnce(firstMetrics.promise)
      .mockReturnValueOnce(nextMetrics.promise)
    renderPanel(createRepository({ getInfraMetrics }))

    await waitFor(() => expect(getInfraMetrics).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('radio', { name: '1시간' }))
    await waitFor(() => expect(getInfraMetrics).toHaveBeenCalledTimes(2))

    await act(async () => { firstMetrics.resolve(metrics) })
    expect(screen.queryByText('82.4')).not.toBeInTheDocument()

    nextMetrics.resolve({ ...metrics, range: '1h', latest: { ...metrics.latest!, cpu: 31.6 }, series: { ...metrics.series!, cpu: points(28, 31.6) } })
    expect(await screen.findByText('31.6')).toBeInTheDocument()
  })

  it('reloads every source from the refresh button', async () => {
    const repository = createRepository()
    renderPanel(repository)
    await screen.findByText('82.4')
    fireEvent.click(screen.getByRole('button', { name: '새로고침' }))
    await waitFor(() => expect(repository.getInfraCost).toHaveBeenCalledTimes(2))
    expect(repository.getInfraMetrics).toHaveBeenCalledTimes(2)
    expect(repository.getXaiUsage).toHaveBeenCalledTimes(2)
  })
})
