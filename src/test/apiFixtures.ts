/**
 * 프레임워크 비의존 API 픽스처.
 *
 * - vitest: apiFixtureServer.ts가 fetch를 스텁하면서 호출한다.
 * - vite dev: dev/mockApiPlugin.ts가 Node 미들웨어에서 호출한다(mode: 'dev').
 *
 * 'test' 모드 동작은 기존 테스트 계약이므로 바꾸지 않는다.
 * 브라우저 워크스루용 확장 라우트는 'dev' 모드에만 추가한다.
 */

export type ApiFixtureMode = 'dev' | 'test'

export interface ApiFixtureOptions {
  mode?: ApiFixtureMode
}

export async function handleApiFixtureRequest(
  request: Request,
  options: ApiFixtureOptions = {},
): Promise<Response> {
  const url = new URL(request.url)
  const path = `${url.pathname}${url.search}`

  if (
    request.method === 'GET' &&
    /^\/api\/materials\/\d+\/file$/.test(path)
  ) {
    return new Response(createFixturePdf(5), {
      headers: {
        'Content-Disposition': 'inline; filename="material.pdf"',
        'Content-Type': 'application/pdf',
      },
    })
  }

  if (
    request.method === 'POST' &&
    /^\/api\/materials\/\d+\/(doc-chat|quiz-chat)$/.test(path)
  ) {
    const body = await readJson<{
      history?: Array<{ content: string; role: string }>
      question?: string
    }>(request)
    const isQuizReview = path.endsWith('/quiz-chat')
    return apiSuccess({
      answer: isQuizReview
        ? `제출한 퀴즈를 기준으로 '${body.question ?? ''}'을 다시 설명할게요.`
        : `자료 전체를 기준으로 '${body.question ?? ''}'에 답변할게요.`,
      warnings: body.history && body.history.length > 10
        ? [{ message: '최근 대화를 중심으로 답변했습니다.', type: 'CONTEXT_TRUNCATED' }]
        : [],
    })
  }

  if (
    request.method === 'GET' &&
    /^\/api\/sessions\/\d+\/stream$/.test(path)
  ) {
    return new Response(
      [
        'event: ready',
        `data: {"sessionId":${path.split('/')[3]},"connectedAt":"2026-09-28T00:00:00Z"}`,
        '',
        'event: status',
        'data: {"stage":"GENERATING"}',
        '',
        'event: content_delta',
        'data: {"text":"개념 정의와 "}',
        '',
        'event: content_delta',
        'data: {"text":"적용 사례를 설명합니다."}',
        '',
        'event: completed',
        'data: {"result":{}}',
        '',
        '',
      ].join('\n'),
      { headers: { 'Content-Type': 'text/event-stream' } },
    )
  }

  if (options.mode === 'dev') {
    const devResponse = await handleDevRoute(request, url)
    if (devResponse) return devResponse
  }

  if (request.method === 'POST' && path === '/api/auth/password-reset/request') {
    return apiSuccess({ message: '등록된 이메일이면 재설정 안내를 발송했습니다.' }, 202)
  }

  if (request.method === 'POST' && path === '/api/auth/password-reset/confirm') {
    const body = await readJson<{ newPassword?: string; token?: string }>(request)
    if (body.token === 'expired-token') {
      return apiFailure('RESET_TOKEN_INVALID', '재설정 링크가 만료되었거나 유효하지 않습니다.', 400)
    }
    return apiSuccess({ message: '비밀번호가 변경되었습니다. 다시 로그인해주세요.' })
  }

  if (request.method === 'POST' && path === '/api/auth/login') {
    const body = await readJson<{ email: string }>(request)
    if (body.email === 'locked@example.com') {
      return apiFailure(
        'INVALID_CREDENTIALS',
        '이메일 또는 비밀번호를 확인하세요.',
        401,
      )
    }
    return apiSuccess({
      accessToken: 'access-token',
      expiresIn: 3600,
      tokenType: 'Bearer',
      user: {
        email: body.email,
        id: 1,
        name: 'learner',
        role: body.email.startsWith('admin')
          ? 'ADMIN'
          : body.email.startsWith('instructor') ? 'INSTRUCTOR' : 'LEARNER',
      },
    })
  }

  if (request.method === 'POST' && path === '/api/auth/google') {
    const body = await readJson<{ idToken: string; role?: string }>(request)
    if (body.idToken === 'new-google-id-token' && !body.role) {
      return apiFailure(
        'SIGNUP_REQUIRED',
        '신규 회원은 가입 정보가 필요합니다.',
        409,
      )
    }
    return apiSuccess({
      accessToken: 'google-access-token',
      expiresIn: 3600,
      tokenType: 'Bearer',
      user: {
        email: 'google@example.com',
        id: 2,
        name: 'Google 사용자',
        role: body.role ?? 'LEARNER',
      },
    })
  }

  if (request.method === 'POST' && path === '/api/auth/refresh') {
    return apiFailure('TOKEN_INVALID', '유효하지 않은 인증 토큰입니다.', 401)
  }

  if (request.method === 'POST' && path === '/api/auth/logout') {
    return apiSuccess(null)
  }

  if (
    request.method === 'GET' &&
    path.startsWith('/api/auth/email-availability?')
  ) {
    return apiSuccess({
      available: url.searchParams.get('email') !== 'existing@example.com',
    })
  }

  if (request.method === 'DELETE' && path === '/api/users/me') {
    const body = await readJson<{ password: string }>(request)
    if (body.password === 'wrong-password-1') {
      return apiFailure('INVALID_CREDENTIALS', '비밀번호가 올바르지 않습니다.', 401)
    }
    return apiSuccess(null)
  }

  if (request.method === 'PATCH' && path === '/api/users/me/password') {
    return apiSuccess({ reauthenticationRequired: true })
  }

  if (request.method === 'POST' && path === '/api/auth/signup') {
    const body = await readJson<{ email: string; name: string }>(request)
    return apiSuccess({
      email: body.email,
      name: body.name,
      userId: 1,
    })
  }

  if (request.method === 'GET' && path === '/api/users/me') {
    return apiSuccess({
      email: 'learner@example.com',
      id: 1,
      name: 'learner',
      role: 'LEARNER',
    })
  }

  if (request.method === 'PATCH' && path === '/api/users/me') {
    const body = await readJson<{ affiliation?: string; name?: string }>(request)
    return apiSuccess({
      affiliation: body.affiliation,
      email: 'learner@example.com',
      id: 1,
      name: body.name ?? 'learner',
      role: 'LEARNER',
    })
  }

  if (request.method === 'GET' && path === '/api/users/me/preferences') {
    return apiSuccess({
      aiAnswerStyle: 'NORMAL',
      newMaterialNotification: true,
      studyReminder: false,
    })
  }

  if (request.method === 'PATCH' && path === '/api/users/me/preferences') {
    return apiSuccess(await readJson(request))
  }

  if (
    request.method === 'GET' &&
    path === '/api/users/me/notifications?page=0&size=20'
  ) {
    return apiSuccess(paged([]))
  }

  if (
    request.method === 'PATCH' &&
    /^\/api\/users\/me\/notifications\/\d+\/read$/.test(path)
  ) {
    return apiSuccess({
      body: '확인할 알림입니다.',
      createdAt: '2026-08-20T00:00:00Z',
      link: {},
      notificationId: Number(path.split('/')[5]),
      readAt: '2026-08-20T00:01:00Z',
      title: '알림',
      type: 'NOTICE_PUBLISHED',
    })
  }

  if (
    request.method === 'DELETE' &&
    /^\/api\/users\/me\/notifications\/\d+$/.test(path)
  ) {
    return apiSuccess(null)
  }

  if (request.method === 'POST' && path === '/api/feedback') {
    return apiSuccess({ createdAt: '2026-08-15T00:00:00Z', feedbackId: 1 })
  }

  if (
    request.method === 'GET' &&
    path === '/api/classrooms?page=0&size=100&sort=RECENT'
  ) {
    return apiSuccess(paged([]))
  }

  if (request.method === 'GET' && path === '/api/classrooms/12') {
    return apiSuccess({
      classroomId: 12,
      color: 'BLUE',
      endDate: '2026-08-16',
      instructorName: '강의자',
      learnerCount: 1,
      name: '자료구조',
      pendingRequestCount: 0,
      progressRate: 0,
      startDate: '2026-08-03',
      status: 'ACTIVE',
      weekCount: 2,
    })
  }

  if (request.method === 'GET' && path === '/api/classrooms/12/weeks') {
    return apiSuccess({
      items: [
        {
          displayOrder: 1,
          materials: [
            {
              materialId: 10,
              pageCount: 5,
              processingStatus: 'READY',
              title: '시험 대비 요약.pdf',
              uploadedAt: '2026-07-22T00:00:00Z',
            },
          ],
          status: 'PUBLISHED',
          title: '핵심 개념',
          weekId: 91,
          weekNumber: 1,
        },
        {
          displayOrder: 2,
          materials: [
            {
              materialId: 11,
              processingStatus: 'PROCESSING',
              title: '강의 노트 5주차.pdf',
              uploadedAt: '2026-07-23T00:00:00Z',
            },
          ],
          status: 'SCHEDULED',
          title: '심화 학습',
          weekId: 92,
          weekNumber: 2,
        },
      ].reverse(),
    })
  }

  if (
    request.method === 'GET' &&
    path.startsWith('/api/users/me/schedule?')
  ) {
    return apiSuccess({ items: [] })
  }

  if (request.method === 'POST' && path === '/api/users/me/schedule') {
    const body = await readJson<{ endsAt: string; hasTime: boolean; startsAt: string; title: string }>(request)
    return apiSuccess({ ...body, kind: 'PERSONAL', scheduleId: 'personal-1' })
  }

  if (request.method === 'PATCH' && path === '/api/users/me/schedule/personal-1') {
    const body = await readJson<{ endsAt?: string; hasTime?: boolean; startsAt?: string; title?: string }>(request)
    return apiSuccess({
      endsAt: body.endsAt ?? '2099-08-03T10:00:00.000Z',
      hasTime: body.hasTime ?? true,
      kind: 'PERSONAL',
      scheduleId: 'personal-1',
      startsAt: body.startsAt ?? '2099-08-03T09:00:00.000Z',
      title: body.title ?? '개인 일정',
    })
  }

  if (request.method === 'DELETE' && path === '/api/users/me/schedule/personal-1') {
    return apiSuccess(null)
  }

  if (request.method === 'GET' && /^\/api\/classrooms\/\d+\/analytics$/.test(path)) {
    return apiSuccess({
      aiQuestionCountLast7Days: 0,
      averageProgressRate: 0,
      inactiveLearnerCountLast7Days: 0,
      lastUpdatedAt: '2026-08-04T12:00:00Z',
      learnerCount: 0,
      materials: [],
      questionsByPage: [],
    })
  }

  if (request.method === 'GET' && /^\/api\/classrooms\/\d+\/students\?/.test(path)) {
    return apiSuccess(paged([]))
  }

  if (request.method === 'GET' && path === '/api/materials?page=0&size=20') {
    return apiSuccess(paged(materialListFixture))
  }

  if (
    request.method === 'GET' &&
    /^\/api\/materials\/\d+\/overview$/.test(path)
  ) {
    const materialId = Number(path.match(/^\/api\/materials\/(\d+)\/overview$/)?.[1] ?? 0)
    return apiSuccess({
      content: null,
      materialId,
      status: 'PENDING',
      updatedAt: null,
    })
  }

  if (request.method === 'POST' && path === '/api/materials') {
    const form = await request.clone().formData()
    return apiSuccess({
      createdAt: '2026-07-27T00:00:00Z',
      materialId: 13,
      processingStatus: 'PROCESSING',
      title: String(form.get('title')),
    })
  }

  if (request.method === 'DELETE' && path === '/api/materials/10') {
    return apiFailure(
      'MATERIAL_HAS_ACTIVE_SESSION',
      '진행 중인 세션이 있는 자료입니다.',
      409,
    )
  }

  if (request.method === 'DELETE' && path === '/api/materials/11') {
    return apiSuccess(null)
  }

  if (request.method === 'GET' && path === '/api/materials/999') {
    return apiFailure('MATERIAL_NOT_FOUND', '자료를 찾을 수 없습니다.', 404)
  }

  if (request.method === 'GET' && path === '/api/materials/10') {
    return apiSuccess(materialFixtures[10])
  }

  if (request.method === 'GET' && path === '/api/materials/14') {
    return apiSuccess(materialFixtures[14])
  }

  if (request.method === 'GET' && path === '/api/sessions?page=0&size=20') {
    return apiSuccess(
      paged([
        {
          currentPage: 1,
          materialId: 10,
          materialTitle: '시험 대비 요약.pdf',
          sessionId: 100,
          status: 'ACTIVE',
          updatedAt: '2026-07-27T00:00:00Z',
        },
        {
          currentPage: 5,
          materialId: 10,
          materialTitle: '시험 대비 요약.pdf',
          sessionId: 101,
          status: 'COMPLETED',
          updatedAt: '2026-07-26T00:00:00Z',
        },
      ]),
    )
  }

  if (request.method === 'POST' && path === '/api/sessions') {
    return apiSuccess({
      currentPage: 1,
      materialId: 10,
      pageStatus: 'NOT_EXPLAINED',
      sessionId: 102,
      status: 'ACTIVE',
      uiActions: [],
    })
  }

  if (
    request.method === 'GET' &&
    path === '/api/sessions/100/quizzes'
  ) {
    return apiSuccess({ quizzes: quizHistoryFixture })
  }

  if (request.method === 'GET' && path === '/api/sessions/103/quizzes') {
    return apiSuccess({ quizzes: [] })
  }

  if (request.method === 'GET' && path === '/api/users/me/memory?materialId=10') {
    return apiSuccess(memoryFixture(10))
  }

  if (request.method === 'DELETE' && path === '/api/sessions/100') {
    return apiSuccess({ sessionId: 100, status: 'DELETED' })
  }

  if (request.method === 'GET' && path === '/api/sessions/999') {
    return apiFailure('SESSION_NOT_FOUND', '세션을 찾을 수 없습니다.', 404)
  }

  if (request.method === 'GET' && path === '/api/sessions/100') {
    return apiSuccess(sessionFixtures[100])
  }

  if (request.method === 'GET' && path === '/api/sessions/103') {
    return apiSuccess(sessionFixtures[103])
  }

  if (
    request.method === 'GET' &&
    path === '/api/sessions/100/messages?size=50'
  ) {
    return apiSuccess({ hasMore: false, items: [], nextCursor: null })
  }

  if (request.method === 'GET' && path === '/api/sessions/103/messages?size=50') {
    return apiSuccess({ hasMore: false, items: [], nextCursor: null })
  }

  if (request.method === 'PATCH' && path === '/api/sessions/100/page') {
    const body = await readJson<{ pageNumber: number }>(request)
    return apiSuccess({
      currentPage: body.pageNumber,
      uiActions: [
        {
          content: '현재 페이지를 설명할까요?',
          noEvent: 'WAIT',
          type: 'BINARY_DECISION',
          yesEvent: 'EXPLAIN_CURRENT_PAGE',
        },
      ],
    })
  }

  if (request.method === 'POST' && path === '/api/sessions/100/turns') {
    return turnResponse(await readJson<{ eventType?: string }>(request))
  }

  if (request.method === 'POST' && path === '/api/sessions/100/quiz-decline') {
    return apiSuccess({
      uiActions: [
        {
          content: '다음 페이지로 이동할까요?',
          noEvent: 'WAIT',
          type: 'BINARY_DECISION',
          yesEvent: 'MOVE_NEXT_PAGE',
        },
      ],
    })
  }

  if (request.method === 'POST' && path === '/api/sessions/100/complete') {
    return apiSuccess({
      currentPage: 5,
      materialId: 10,
      sessionId: 100,
      status: 'COMPLETED',
      updatedAt: '2026-07-27T00:00:00Z',
    })
  }

  if (request.method === 'GET' && path === '/api/quizzes/50') {
    return apiSuccess(quizFixture)
  }

  if (request.method === 'GET' && path === '/api/quizzes/51') {
    return apiSuccess({
      questions: [
        {
          maxScore: 100,
          questionId: 'ox-1',
          questionText: '현재 설명은 참입니까?',
        },
      ],
      quizId: 51,
      quizType: 'OX',
      sessionId: 100,
      submitted: false,
      title: 'OX 확인 퀴즈',
    })
  }

  if (request.method === 'POST' && path === '/api/quizzes/50/submit') {
    return apiSuccess(quizSubmitFixture)
  }

  if (request.method === 'GET' && path === '/api/quizzes/50/submission') {
    return apiSuccess({
      items: [
        {
          correctAnswer: 'mcq-a',
          explanation: '새 개념은 정의부터 확인해야 합니다.',
          feedback: '개념의 정의를 먼저 확인하는 것이 맞습니다.',
          maxScore: 50,
          questionId: 'question-mcq',
          score: 50,
          submittedAnswer: 'mcq-a',
          verdict: 'CORRECT',
        },
        {
          correctAnswer: 'review-a',
          explanation: '이해가 낮은 페이지를 복습해야 합니다.',
          feedback: '복습 순서를 다시 확인해 보세요.',
          maxScore: 50,
          questionId: 'question-review',
          score: 0,
          submittedAnswer: 'review-b',
          verdict: 'WRONG',
        },
      ],
      maxScore: 100,
      passed: false,
      quizId: 50,
      score: 48,
      submissionId: 200,
      submittedAt: '2026-07-28T00:10:00Z',
    })
  }

  return apiFailure('NOT_FOUND', `${request.method} ${path}`, 404)
}

/**
 * dev 전용 확장 — 테스트 픽스처가 커버하지 않아 브라우저 워크스루가 끊기는 구간을 메운다.
 * (세션 101·102 상세, 자료 11~13 상세, 비어 있지 않은 채팅 이력, refresh 성공)
 */
interface DevAuthUser {
  email: string
  id: number
  name: string
  role: 'ADMIN' | 'INSTRUCTOR' | 'LEARNER'
}

let devAuthUser: DevAuthUser | null = null

async function handleDevRoute(
  request: Request,
  url: URL,
): Promise<Response | undefined> {
  const { method } = request
  const { pathname } = url

  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readJson<{ email: string }>(request)
    if (body.email === 'locked@example.com') {
      return apiFailure('INVALID_CREDENTIALS', '이메일 또는 비밀번호를 확인하세요.', 401)
    }
    const role = body.email.startsWith('admin')
      ? 'ADMIN'
      : body.email.startsWith('instructor') ? 'INSTRUCTOR' : 'LEARNER'
    devAuthUser = {
      email: body.email,
      id: role === 'ADMIN' ? 1 : role === 'INSTRUCTOR' ? 2 : 3,
      name: role === 'ADMIN' ? '관리자' : role === 'INSTRUCTOR' ? '강의자' : '학습자',
      role,
    }
    return apiSuccess({
      accessToken: `dev-${role.toLowerCase()}-access-token`,
      expiresIn: 3600,
      tokenType: 'Bearer',
      user: devAuthUser,
    })
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    devAuthUser = null
    return apiSuccess(null)
  }

  // 새로고침만으로 로그인 상태가 복원되도록 (DEC-004 경로 그대로 검증)
  if (method === 'POST' && pathname === '/api/auth/refresh') {
    if (!devAuthUser) {
      return apiFailure('TOKEN_INVALID', '유효하지 않은 인증 토큰입니다.', 401)
    }
    return apiSuccess({
      accessToken: `dev-${devAuthUser.role.toLowerCase()}-access-token`,
      expiresIn: 3600,
      tokenType: 'Bearer',
    })
  }

  if (method === 'GET' && pathname === '/api/users/me') {
    return devAuthUser
      ? apiSuccess(devAuthUser)
      : apiFailure('TOKEN_INVALID', '유효하지 않은 인증 토큰입니다.', 401)
  }

  if (method === 'GET' && pathname === '/api/classrooms') {
    const classrooms = [
      { averageProgressRate: 64, classroomId: 12, color: 'BLUE', endDate: '2026-12-13', instructorName: '강의자', learnerCount: 12, materialCount: 8, name: 'aws', pendingRequestCount: 0, startDate: '2026-09-01', status: 'ACTIVE', weekCount: 15 },
      { averageProgressRate: 38, classroomId: 13, color: 'GREEN', endDate: '2026-12-13', instructorName: '강의자', learnerCount: 9, materialCount: 7, name: 'test', pendingRequestCount: 0, startDate: '2026-09-01', status: 'ACTIVE', weekCount: 15 },
      { averageProgressRate: 81, classroomId: 14, color: 'PURPLE', endDate: '2026-12-13', instructorName: '강의자', learnerCount: 24, materialCount: 15, name: 'CER 논변 학습', pendingRequestCount: 0, startDate: '2026-09-01', status: 'ACTIVE', weekCount: 15 },
    ]
    const query = (url.searchParams.get('q') ?? '').toLocaleLowerCase('ko-KR')
    const items = query
      ? classrooms.filter((classroom) => classroom.name.toLocaleLowerCase('ko-KR').includes(query))
      : classrooms
    return apiSuccess({ items, page: 0, size: 100, totalElements: items.length, totalPages: 1 })
  }

  const inviteCode = /^\/api\/classrooms\/(12|13|14)\/invite-code$/.exec(pathname)
  if (method === 'GET' && inviteCode) {
    const codes: Record<string, string> = { 12: 'AKC2-6KZX', 13: 'CSNT-8NTX', 14: 'MRT9-2QLD' }
    return apiSuccess({ inviteCode: codes[inviteCode[1]] })
  }

  const classroomWeeks = /^\/api\/classrooms\/(12|13|14)\/weeks$/.exec(pathname)
  if (method === 'GET' && classroomWeeks) {
    const materialCounts: Record<string, number> = { 12: 8, 13: 7, 14: 15 }
    const materials = Array.from({ length: materialCounts[classroomWeeks[1]] }, (_, index) => ({
      materialId: Number(`${classroomWeeks[1]}${index + 1}`),
      processingStatus: 'READY',
      title: `${index + 1}주차 학습 자료.pdf`,
      uploadedAt: '2026-09-01T00:00:00Z',
    }))
    return apiSuccess({ items: [{ displayOrder: 1, materials, status: 'PUBLISHED', title: '학습 자료', weekId: Number(classroomWeeks[1]), weekNumber: 1 }] })
  }

  if (method === 'GET' && pathname === '/api/admin/users') {
    const users = [
      { authProvider: 'LOCAL', createdAt: '2026-09-08T01:00:00Z', email: 'learner@example.com', id: 106, lastActiveAt: '2026-09-12T03:00:00Z', name: '테스트 학습자', role: 'LEARNER', status: 'ACTIVE' },
      { authProvider: 'LOCAL', createdAt: '2026-09-08T00:00:00Z', email: 'instructor@example.com', id: 105, lastActiveAt: '2026-09-12T00:00:00Z', name: '윤창희', role: 'INSTRUCTOR', status: 'ACTIVE' },
      { authProvider: 'GOOGLE', createdAt: '2026-09-07T01:00:00Z', email: 'member@example.com', id: 104, lastActiveAt: '2026-09-11T03:00:00Z', name: '매곡중1', role: 'LEARNER', status: 'ACTIVE' },
      { authProvider: 'GOOGLE', createdAt: '2026-09-03T01:00:00Z', email: 'teacher@example.com', id: 103, lastActiveAt: '2026-09-10T03:00:00Z', name: '고영빈', role: 'INSTRUCTOR', status: 'ACTIVE' },
      { authProvider: 'LOCAL', createdAt: '2026-08-30T01:00:00Z', email: 'admin@example.com', id: 1, lastActiveAt: '2026-09-12T04:00:00Z', name: 'admin', role: 'ADMIN', status: 'ACTIVE' },
    ]
    const role = url.searchParams.get('role')
    const status = url.searchParams.get('status')
    const query = (url.searchParams.get('q') ?? '').toLowerCase()
    const filtered = users.filter((user) => (!role || user.role === role)
      && (!status || user.status === status)
      && (!query || user.name.toLowerCase().includes(query) || user.email.toLowerCase().includes(query)))
    const size = Number(url.searchParams.get('size') ?? 20)
    const page = Number(url.searchParams.get('page') ?? 0)
    return apiSuccess({
      items: filtered.slice(page * size, (page + 1) * size),
      page,
      size,
      totalElements: filtered.length,
      totalPages: Math.ceil(filtered.length / size),
    })
  }

  const adminUserDetail = /^\/api\/admin\/users\/(\d+)$/.exec(pathname)
  if (method === 'GET' && adminUserDetail) {
    const id = Number(adminUserDetail[1])
    return apiSuccess({ affiliation: id === 1 ? null : '울산대학교', authProvider: id === 1 ? 'LOCAL' : 'GOOGLE', consentedAt: '2026-09-01T00:00:00Z', createdAt: '2026-09-01T00:00:00Z', email: `member${id}@example.com`, id, lastActiveAt: '2026-09-12T03:00:00Z', name: `회원 ${id}`, role: id === 1 ? 'ADMIN' : 'LEARNER', status: 'ACTIVE' })
  }

  if (method === 'GET' && pathname === '/api/admin/classrooms') {
    const classrooms = [
      { createdAt: '2026-09-09T01:00:00Z', id: 24, instructor: { id: 21, name: '이건희' }, memberCount: 0, name: 'CER 논변 학습', status: 'ACTIVE' },
      { createdAt: '2026-09-08T01:00:00Z', id: 23, instructor: { id: 22, name: '윤창희' }, memberCount: 1, name: '화학', status: 'ACTIVE' },
      { createdAt: '2026-09-07T01:00:00Z', id: 22, instructor: { id: 23, name: '고영빈' }, memberCount: 12, name: 'AX대학원 데이터엔지니어링', status: 'ACTIVE' },
      { createdAt: '2026-09-03T01:00:00Z', id: 21, instructor: { id: 24, name: '진동섭' }, memberCount: 51, name: 'SK-Mini-CDS과정', status: 'ACTIVE' },
    ]
    const size = Number(url.searchParams.get('size') ?? 20)
    const page = Number(url.searchParams.get('page') ?? 0)
    return apiSuccess({ items: classrooms.slice(page * size, (page + 1) * size), page, size, totalElements: classrooms.length, totalPages: Math.ceil(classrooms.length / size) })
  }

  const adminClassroomDetail = /^\/api\/admin\/classrooms\/(\d+)$/.exec(pathname)
  if (method === 'GET' && adminClassroomDetail) {
    const id = Number(adminClassroomDetail[1])
    return apiSuccess({ createdAt: '2026-09-01T00:00:00Z', id, instructor: { id: 21, name: '강의자' }, memberCount: 2, members: [{ joinedAt: '2026-09-02T00:00:00Z', name: '학습자 1', role: 'LEARNER', userId: 31 }, { joinedAt: '2026-09-03T00:00:00Z', name: '학습자 2', role: 'LEARNER', userId: 32 }], name: `강의실 ${id}`, status: 'ACTIVE' })
  }

  if (method === 'GET' && pathname === '/api/admin/ai-usage/summary') {
    return apiSuccess({
      daily: [
        { callCount: 32, date: '2026-09-06', failCount: 1, inputTokens: 420000, outputTokens: 180000, reasoningTokens: 70000, successCount: 31 },
        { callCount: 89, date: '2026-09-07', failCount: 2, inputTokens: 1200000, outputTokens: 510000, reasoningTokens: 160000, successCount: 87 },
        { callCount: 52, date: '2026-09-08', failCount: 1, inputTokens: 710000, outputTokens: 290000, reasoningTokens: 90000, successCount: 51 },
        { callCount: 86, date: '2026-09-09', failCount: 2, inputTokens: 1180000, outputTokens: 470000, reasoningTokens: 160000, successCount: 84 },
        { callCount: 39, date: '2026-09-10', failCount: 1, inputTokens: 530000, outputTokens: 210000, reasoningTokens: 80000, successCount: 38 },
      ],
      features: [
        { callCount: 156, feature: 'TURN', inputTokens: 2200000, outputTokens: 810000, reasoningTokens: 270000 },
        { callCount: 61, feature: 'DOC_CHAT', inputTokens: 840000, outputTokens: 330000, reasoningTokens: 110000 },
        { callCount: 46, feature: 'QUIZ_ASSESSMENT', inputTokens: 620000, outputTokens: 260000, reasoningTokens: 90000 },
        { callCount: 35, feature: 'GRADE', inputTokens: 470000, outputTokens: 190000, reasoningTokens: 70000 },
      ],
    })
  }

  if (method === 'GET' && pathname === '/api/admin/ai-usage/users') {
    return apiSuccess({ items: [
      { callCount: 93, email: 'gorilla.kr@example.com', inputTokens: 1300000, name: '고영빈', outputTokens: 500000, reasoningTokens: 153000, status: 'ACTIVE', userId: 103 },
      { callCount: 91, email: 'teacher@example.com', inputTokens: 1270000, name: '김대현', outputTokens: 490000, reasoningTokens: 151000, status: 'ACTIVE', userId: 104 },
      { callCount: 57, email: 'learner@example.com', inputTokens: 780000, name: '이정민', outputTokens: 300000, reasoningTokens: 117000, status: 'ACTIVE', userId: 106 },
    ] })
  }

  if ((method === 'GET' && pathname === '/api/admin/xai/overview') || (method === 'POST' && pathname === '/api/admin/xai/sync')) {
    return apiSuccess({
      available: true,
      averageDailyCost7d: '4.85',
      costSource: 'INTERNAL',
      currentMonthCostUsd: '72.75',
      fetchedAt: '2026-09-20T08:00:00Z',
      lastSuccessfulSyncAt: '2026-09-20T08:00:00Z',
      postpaidLimitUsd: '300.00',
      postpaidRemainingUsd: '227.25',
      postpaidUsedUsd: '72.75',
      prepaidAvailableUsd: '110.00',
      prepaidBalanceUsd: '125.00',
      prepaidUsedThisPeriodUsd: '15.00',
      projectedDepletionAt: '2026-12-01T08:00:00Z',
      riskLevel: 'NORMAL',
      stale: false,
      totalAvailableUsd: '337.25',
    })
  }

  if (method === 'GET' && pathname === '/api/admin/xai/credits') {
    return apiSuccess({
      available: true,
      fetchedAt: '2026-09-20T08:00:00Z',
      lastSuccessfulSyncAt: '2026-09-20T08:00:00Z',
      postpaidLimitUsd: '300.00',
      postpaidRemainingUsd: '227.25',
      postpaidUsedUsd: '72.75',
      prepaidAvailableUsd: '110.00',
      prepaidBalanceUsd: '125.00',
      prepaidUsedThisPeriodUsd: '15.00',
      stale: false,
    })
  }

  if (method === 'GET' && pathname === '/api/admin/xai/status') {
    return apiSuccess({
      available: true,
      lastFailureAt: null,
      lastSuccessfulSyncAt: '2026-09-20T08:00:00Z',
      recentErrorClassification: null,
    })
  }

  if (method === 'GET' && pathname === '/api/admin/xai/usage') {
    const from = url.searchParams.get('from') ?? '2026-08-03'
    const to = url.searchParams.get('to') ?? '2026-09-01'
    const groupBy = url.searchParams.get('groupBy') ?? 'FEATURE'
    return apiSuccess({
      from,
      granularity: 'DAY',
      groupBy,
      items: [
        { callCount: 41, costUsd: '1.84', date: '2026-08-30', group: 'TURN', tokenCount: 512000 },
        { callCount: 12, costUsd: '0.62', date: '2026-08-30', group: 'DOC_CHAT', tokenCount: 168000 },
        { callCount: 55, costUsd: '2.47', date: '2026-08-31', group: 'TURN', tokenCount: 690000 },
        { callCount: 18, costUsd: '0.93', date: '2026-08-31', group: 'QUIZ_ASSESSMENT', tokenCount: 241000 },
        { callCount: 9, costUsd: '0.41', date: '2026-08-31', group: 'REPORT', tokenCount: 102000 },
      ],
      metric: 'COST',
      to,
      unknownCostCalls: 0,
    })
  }

  if (method === 'GET' && pathname === '/api/admin/mail/deliveries') {
    const status = url.searchParams.get('status')
    const items = status === 'FAILED'
      ? [{ attemptCount: 3, createdAt: '2026-09-01T00:12:00Z', errorSummary: 'SES 응답 지연', id: 501, providerMessageId: null, recipient: 'learner@example.com', sentAt: null, status: 'FAILED', subject: '이메일 인증', type: 'EMAIL_VERIFY' }]
      : []
    return apiSuccess({ items, page: 0, size: Number(url.searchParams.get('size') ?? 20), totalElements: items.length, totalPages: items.length ? 1 : 0 })
  }

  if (method === 'GET' && pathname === '/api/admin/infra/metrics') {
    const env = url.searchParams.get('env') ?? 'prod'
    const range = url.searchParams.get('range') ?? '24h'
    const metricPoints = (first: number, second: number) => [
      { t: '2026-09-01T00:00:00Z', v: first },
      { t: '2026-09-01T01:00:00Z', v: second },
    ]
    return apiSuccess({
      available: true,
      env,
      from: '2026-09-01T00:00:00Z',
      latest: { cpu: 42.3, disk: 58.2, mem: 61.4, status: 0 },
      periodSeconds: range === '1h' ? 60 : range === '7d' ? 3600 : 300,
      range,
      series: {
        cpu: metricPoints(35.1, 42.3),
        disk: metricPoints(57.9, 58.2),
        mem: metricPoints(60.2, 61.4),
        netIn: metricPoints(1_024_000, 2_450_000),
        netOut: metricPoints(640_000, 1_320_000),
        status: metricPoints(0, 0),
      },
      to: '2026-09-01T01:00:00Z',
    })
  }

  if (method === 'GET' && pathname === '/api/admin/infra/cost') {
    return apiSuccess({
      available: true,
      currency: 'USD',
      daily: [
        { date: '2026-08-18', total: 1.38 },
        { date: '2026-08-19', total: 1.42 },
        { date: '2026-08-20', total: 1.51 },
        { date: '2026-08-21', total: 1.47 },
        { date: '2026-08-22', total: 1.62 },
        { date: '2026-08-23', total: 1.71 },
        { date: '2026-08-24', total: 1.79 },
        { date: '2026-08-25', total: 1.86 },
        { date: '2026-08-26', total: 1.91 },
        { date: '2026-08-27', total: 1.88 },
        { date: '2026-08-28', total: 1.94 },
        { date: '2026-08-29', total: 1.97 },
        { date: '2026-08-30', total: 1.84 },
        { date: '2026-08-31', total: 2.06 },
      ],
      monthToDate: {
        byService: [
          { amount: 24.18, service: 'Amazon Elastic Compute Cloud' },
          { amount: 4.72, service: 'Amazon Relational Database Service' },
        ],
        total: 28.9,
      },
      note: '비용 데이터는 어제까지 확정됩니다.',
      updatedAt: '2026-09-01T00:30:00Z',
    })
  }

  if (method === 'GET' && pathname === '/api/admin/infra/app') {
    return apiSuccess({
      aiService: { checkedAt: '2026-09-01T00:59:00Z', status: 'UP' },
      available: true,
      db: { activeConnections: 3, idleConnections: 7, maxConnections: 10 },
      http: { averageResponseTimeMs: 34.2, requestCount: 1240, serverErrorCount: 2 },
      jvm: {
        gcCount: 18,
        heapCommittedBytes: 402_653_184,
        heapMaxBytes: 536_870_912,
        heapUsedBytes: 268_435_456,
        liveThreads: 46,
      },
      uptimeSeconds: 274_320,
    })
  }

  if (method === 'POST' && pathname === '/api/sessions') {
    const body = await readJson<{ materialId: number | string }>(request)
    const materialId = Number(body.materialId) || 14
    return apiSuccess({
      ...sessionFixtures[102],
      materialId,
      materialTitle: materialFixtures[materialId]?.title ?? '새 학습 자료.pdf',
    })
  }

  const materialDetail = /^\/api\/materials\/(\d+)$/.exec(pathname)
  if (method === 'GET' && materialDetail) {
    const material = materialFixtures[Number(materialDetail[1])]
    return material
      ? apiSuccess(material)
      : apiFailure('MATERIAL_NOT_FOUND', '자료를 찾을 수 없습니다.', 404)
  }

  const sessionDetail = /^\/api\/sessions\/(\d+)$/.exec(pathname)
  if (sessionDetail) {
    const sessionId = Number(sessionDetail[1])
    const session = sessionFixtures[sessionId]
    if (!session) {
      return apiFailure('SESSION_NOT_FOUND', '세션을 찾을 수 없습니다.', 404)
    }
    if (method === 'GET') return apiSuccess(session)
    if (method === 'DELETE') return apiSuccess({ sessionId, status: 'DELETED' })
  }

  const sessionScoped = /^\/api\/sessions\/(\d+)\/(messages|quizzes|page|turns|complete)$/.exec(
    pathname,
  )
  if (sessionScoped) {
    const sessionId = Number(sessionScoped[1])
    const segment = sessionScoped[2]
    const session = sessionFixtures[sessionId]
    if (!session) {
      return apiFailure('SESSION_NOT_FOUND', '세션을 찾을 수 없습니다.', 404)
    }

    if (method === 'GET' && segment === 'messages') {
      return apiSuccess(paged(sessionId === 100 ? messageHistoryFixture : []))
    }
    if (method === 'GET' && segment === 'quizzes') {
      return apiSuccess(paged(sessionId === 100 ? quizHistoryFixture : []))
    }
    if (method === 'PATCH' && segment === 'page') {
      const body = await readJson<{ pageNumber: number }>(request)
      return apiSuccess({
        currentPage: body.pageNumber,
        uiActions: [
          {
            content: '현재 페이지를 설명할까요?',
            noEvent: 'WAIT',
            type: 'BINARY_DECISION',
            yesEvent: 'EXPLAIN_CURRENT_PAGE',
          },
        ],
      })
    }
    if (method === 'POST' && segment === 'turns') {
      return turnResponse(await readJson<{ eventType?: string }>(request))
    }
    if (method === 'POST' && segment === 'complete') {
      return apiSuccess({ ...session, status: 'COMPLETED' })
    }
  }

  if (method === 'GET' && pathname === '/api/users/me/memory') {
    const materialId = Number(url.searchParams.get('materialId')) || 10
    return apiSuccess(memoryFixture(materialId))
  }

  return undefined
}

export function apiSuccess(data: unknown, status = 200): Response {
  return jsonResponse({ data, message: '요청이 성공했습니다.', success: true }, status)
}

export function apiFailure(
  code: string,
  message: string,
  status: number,
): Response {
  return jsonResponse(
    {
      error: { code, details: [], message },
      success: false,
    },
    status,
  )
}

function paged(items: unknown[]) {
  return {
    items,
    page: 0,
    size: 20,
    totalElements: items.length,
    totalPages: items.length > 0 ? 1 : 0,
  }
}

async function readJson<T>(request: Request): Promise<T> {
  return (await request.clone().json()) as T
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    status,
  })
}

function createFixturePdf(pageCount: number): Uint8Array {
  const fontObjectNumber = 3 + pageCount * 2
  const pageObjectNumbers = Array.from(
    { length: pageCount },
    (_, index) => 3 + index * 2,
  )
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageObjectNumbers.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`,
  ]

  pageObjectNumbers.forEach((pageObjectNumber, index) => {
    const contentObjectNumber = pageObjectNumber + 1
    const stream = `BT /F1 24 Tf 72 720 Td (EduPilot PDF page ${index + 1}) Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentObjectNumber} 0 R /Resources << /Font << /F1 ${fontObjectNumber} 0 R >> >> >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    )
  })
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(new TextEncoder().encode(pdf).length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = new TextEncoder().encode(pdf).length
  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += '0000000000 65535 f \n'
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  })
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`
  pdf += `startxref\n${xrefOffset}\n%%EOF`
  return new TextEncoder().encode(pdf)
}

function turnResponse(body: { eventType?: string }): Response {
  if (body.eventType === 'EXPLAIN_CURRENT_PAGE') {
    return apiSuccess({
      messages: [
        {
          content: '이 페이지는 핵심 개념의 정의를 다룹니다.',
          createdAt: '2026-07-27T00:00:00Z',
          messageId: 502,
          messageType: 'EXPLANATION',
          senderType: 'AI',
        },
      ],
      state: {},
      uiActions: [
        {
          content: '퀴즈를 진행할까요?',
          noEvent: 'WAIT',
          type: 'BINARY_DECISION',
          yesEvent: 'SHOW_QUIZ_TYPE_SELECT',
        },
      ],
    })
  }

  if (body.eventType === 'QUIZ_TYPE_SELECTED') {
    return apiSuccess({
      messages: [],
      state: { activeQuizId: 50 },
      uiActions: [],
    })
  }

  return apiSuccess({
    messages: [
      {
        content: '개념 정의와 적용 사례를 분리해서 정리해 보세요.',
        createdAt: '2026-07-27T00:00:00Z',
        messageId: 501,
        messageType: 'REPAIR',
        senderType: 'AI',
      },
    ],
    state: { currentPage: 2, pageStatus: 'IN_PROGRESS' },
    uiActions: [],
  })
}

const materialFixtures: Record<number, Record<string, unknown> | undefined> = {
  10: {
    activeSessionId: 100,
    createdAt: '2026-07-22T00:00:00Z',
    fileSizeBytes: 12_480_000,
    materialId: 10,
    pageCount: 5,
    processingStatus: 'READY',
    title: '시험 대비 요약.pdf',
  },
  11: {
    createdAt: '2026-07-23T00:00:00Z',
    fileSizeBytes: 4_200_000,
    materialId: 11,
    processingStatus: 'PROCESSING',
    title: '강의 노트 5주차.pdf',
  },
  12: {
    createdAt: '2026-07-21T00:00:00Z',
    failureReason: '텍스트를 추출할 수 없는 스캔 이미지 PDF입니다.',
    fileSizeBytes: 8_100_000,
    materialId: 12,
    processingStatus: 'FAILED',
    title: '스캔본 복습자료.pdf',
  },
  13: {
    createdAt: '2026-07-27T00:00:00Z',
    fileSizeBytes: 1_200_000,
    materialId: 13,
    processingStatus: 'PROCESSING',
    title: '업로드한 자료.pdf',
  },
  14: {
    createdAt: '2026-07-24T00:00:00Z',
    fileSizeBytes: 2_048_000,
    materialId: 14,
    pageCount: 8,
    processingStatus: 'READY',
    title: '새 학습 자료.pdf',
  },
}

const materialListFixture = [
  materialFixtures[10],
  {
    createdAt: '2026-07-23T00:00:00Z',
    materialId: 11,
    processingStatus: 'PROCESSING',
    title: '강의 노트 5주차.pdf',
  },
  {
    createdAt: '2026-07-21T00:00:00Z',
    materialId: 12,
    processingStatus: 'FAILED',
    title: '스캔본 복습자료.pdf',
  },
]

const sessionFixtures: Record<number, Record<string, unknown> | undefined> = {
  100: {
    currentPage: 1,
    materialId: 10,
    pageStatus: 'EXPLAINED',
    pendingDiagnosis: {
      diagnosisId: 42,
      prompt: '오답을 고른 이유와 헷갈린 개념을 적어 보세요.',
      quizScore: 48,
      sourceQuestion: '현재 페이지 핵심 개념',
    },
    sessionId: 100,
    status: 'ACTIVE',
    uiActions: [
      {
        content: '현재 페이지를 설명할까요?',
        noEvent: 'WAIT',
        type: 'BINARY_DECISION',
        yesEvent: 'EXPLAIN_CURRENT_PAGE',
      },
    ],
    updatedAt: '2026-07-27T00:00:00Z',
  },
  101: {
    currentPage: 5,
    materialId: 10,
    materialTitle: '시험 대비 요약.pdf',
    pageStatus: 'EXPLAINED',
    sessionId: 101,
    status: 'COMPLETED',
    uiActions: [],
    updatedAt: '2026-07-26T00:00:00Z',
  },
  102: {
    currentPage: 1,
    materialId: 14,
    materialTitle: '새 학습 자료.pdf',
    pageStatus: 'NOT_EXPLAINED',
    sessionId: 102,
    status: 'ACTIVE',
    uiActions: [
      {
        content: '강의를 시작할까요?',
        noEvent: 'WAIT',
        type: 'BINARY_DECISION',
        yesEvent: 'EXPLAIN_CURRENT_PAGE',
      },
    ],
    updatedAt: '2026-07-28T00:00:00Z',
  },
  103: {
    activeQuizId: 50,
    currentPage: 2,
    materialId: 10,
    materialTitle: '시험 대비 요약.pdf',
    pageStatus: 'QUIZ_READY',
    sessionId: 103,
    status: 'ACTIVE',
    uiActions: [],
    updatedAt: '2026-08-06T00:00:00Z',
  },
}

const messageHistoryFixture = [
  {
    content: '이 자료의 1쪽을 요약해 줘',
    createdAt: '2026-07-28T01:00:00Z',
    messageId: 401,
    messageType: 'QA',
    pageNumber: 1,
    senderType: 'USER',
  },
  {
    content:
      '**핵심 정리**\n\n- 평균은 자료 전체를 대표하는 값입니다.\n- 편차는 각 값이 평균에서 떨어진 정도입니다.\n\n다음 쪽에서는 분산을 다룹니다.',
    createdAt: '2026-07-28T01:00:05Z',
    messageId: 402,
    messageType: 'EXPLANATION',
    pageNumber: 1,
    senderType: 'AI',
  },
]

const quizHistoryFixture = [
  {
    createdAt: '2026-07-28T00:00:00Z',
    maxScore: 100,
    passed: false,
    quizId: 50,
    quizType: 'MCQ',
    score: 48,
    submitted: true,
    title: '학습 확인 퀴즈',
  },
]

function memoryFixture(materialId: number) {
  return {
    explanationPreferences: ['쉬운 예시 중심 설명 선호'],
    materialId,
    memoryDigest: '수식 전개를 어려워하고 쉬운 예시를 선호함',
    preferredQuizTypes: ['MCQ'],
    strengths: ['평균 개념을 정확히 사용함'],
    updatedAt: '2026-07-27T00:00:00Z',
    weaknesses: ['수식 전개 과정 설명'],
  }
}

const quizSubmitFixture = {
  gradingResult: {
    items: [
      {
        feedback: '개념의 정의를 먼저 확인하는 것이 맞습니다.',
        maxScore: 50,
        questionId: 'question-mcq',
        score: 50,
        verdict: 'CORRECT',
      },
      {
        feedback: '복습 순서를 다시 확인해 보세요.',
        maxScore: 50,
        questionId: 'question-review',
        score: 0,
        verdict: 'WRONG',
      },
    ],
  },
  maxScore: 100,
  passed: false,
  quizId: 50,
  score: 48,
  submissionId: 200,
  uiActions: [{ diagnosisId: 42, type: 'DIAGNOSIS_QUESTION' }],
}

const quizFixture = {
  questions: [
    {
      maxScore: 50,
      options: [
        { optionId: 'mcq-a', text: '개념의 정의를 먼저 확인한다.' },
        { optionId: 'mcq-b', text: '본문 전체를 암기한다.' },
      ],
      questionId: 'question-mcq',
      questionText:
        '새 개념을 학습할 때 가장 먼저 확인할 정보는 무엇인가요?',
    },
    {
      maxScore: 50,
      options: [
        { optionId: 'review-a', text: '이해가 낮은 페이지를 다시 읽는다.' },
        { optionId: 'review-b', text: '아무 답이나 선택한다.' },
      ],
      questionId: 'question-review',
      questionText: '학습 중 이해가 낮은 부분이 생기면 어떻게 해야 하나요?',
    },
  ],
  quizId: 50,
  quizType: 'MCQ',
  sessionId: 100,
  submitted: false,
  title: '학습 확인 퀴즈',
}
