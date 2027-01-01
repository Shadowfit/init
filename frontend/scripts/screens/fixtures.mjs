// 화면 캡처용 가짜 서버 응답(#1500, #1493). 지어낸 값이다. 없는 조회가 있으면 캡처가 끝날 때 알려 준다.
export const NOW = '2026-12-16T10:00:00+09:00'; // 수요일. 날짜가 바뀌어도 같은 화면이 나오게 앱의 시계를 여기에 맞춘다
export const EMAIL = 'capture@example.com';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const day = (d) => `2026-12-${String(d).padStart(2, '0')}`;
const session = (sessionId, syncRate) => ({
  sessionId, exerciseName: '스쿼트', setSummary: '1세트 · 10회', syncRate, scoreAvailable: true, measured: true, measurementStatus: 'MEASURED',
  syncGoodThreshold: 80, syncWarnThreshold: 60,
});
const totals = (sessions, rate) => ({
  sessions, activeDays: sessions, totalReps: sessions * 30, empty: sessions === 0, repWeightedSyncRate: rate, sessionWeightedSyncRate: rate,
});
const week = (thisWeek, lastWeek) => ({
  thisWeek, lastWeek, periodStart: day(14), periodEnd: day(20),
  sentences: thisWeek.empty ? [] : ['이번 주에 3일 운동했어요.', '지난주보다 하루 더 했어요.'],
});
const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
const rates = [82, 79, 71, 68, 74, 70, 66, 72, 85, 81];

const report = {
  sessionId: 7, startTime: `${day(16)}T09:30:00`, avgSyncRate: 75, totalReps: 10, rejectedReps: 1, rejectedRepsByReason: { DEPTH_NOT_CONFIRMED: 1 },
  workoutMinutes: 6, caloriesBurned: 34, scoreAvailable: true, measurementStatus: 'MEASURED', completedWithoutAi: false,
  comparisonWithPrevious: { syncRateDiff: 3, workoutMinutesDiff: 1, caloriesDiff: 4 },
  squatDepthAnalysis: { depthGrade: 'FAIR', depthMode: 'FULL', depthScore: 68, narrative: ['목표보다 얕은 회차가 있었어요.'], repDepths: [], targetKneeDeg: 95 },
  lungeDepthAnalysis: null, lungeStepLengthAnalysis: null, lungeTrunkLeanAnalysis: null, squatTrunkLeanAnalysis: null,
  syncGoodThreshold: 80, syncWarnThreshold: 60,
  syncRateDetails: [{ exerciseId: 1, name: '스쿼트', setInfo: '1세트 · 10회', syncRate: 75 }],
  sets: [{ setNo: 1, reps: 10, avgSyncRate: 75, startedSec: 5, endedSec: 60 }],
  repTrend: rates.map((syncRate, i) => ({ repNumber: i + 1, attemptNumber: null, counted: true, rejectReason: null, syncRate, timeStamp: `00:${10 + i * 4}`, timestampSec: 10 + i * 4 })),
  worstSection: { exerciseName: '스쿼트', jointCoordinates: null, poseDataId: 1, reason: '시범보다 얕게 앉았어요.', repNumber: 7, timeStamp: '00:34' },
  aiSafetyReport: '무릎이 발끝과 같은 쪽을 향하게 해 보세요.',
};

const FULL = {
  '/member/consents': { agreed: [], current: {}, enforced: true, missing: [] },
  [`/member/onboarding/${EMAIL}`]: { id: 1, username: '지호', height: 172, weight: 68, workoutLevel: 'BEGINNER', selectedPersona: 'BEGINNER', preferredUrl: null },
  '/preferences/tts': { ttsEnabled: true, ttsSpeed: 1 },
  '/reports/calendar': {
    year: 2026, month: 12, consecutiveDays: 3, monthlyExerciseDays: 7, totalAvgSyncRate: 78,
    records: [1, 3, 7, 9, 14, 15, 16].map((d, i) => ({ date: day(d), hasRecord: true, dailyAvgSyncRate: [84, 72, 55, 81, 77, 90, 75][i] })),
  },
  '/reports/daily': { date: day(16), memo: null, mood: null, totalWorkouts: 2, sessions: [session(7, 75), session(6, 82)] },
  '/reports/weekly-summary': {
    dateRange: '12.14 - 12.20', totalCalories: 96, totalMinutes: 18, totalWorkouts: 3, summary: week(totals(3, 78), totals(2, 74)),
    dailyLogs: DAYS.map((dayOfWeek, i) => ({ dayOfWeek, today: i === 2, workoutMinutes: [6, 5, 7, 0, 0, 0, 0][i] })), todayDetails: [session(7, 75)],
  },
  '/reports/weekly-report': { aiGeneratedAt: null, aiSummary: null, aiSummarySource: 'TEMPLATE_FALLBACK', periodStart: day(7), periodEnd: day(13), summary: week(totals(2, 74), totals(1, 70)) },
  '/patterns/intensity-trend': { sufficientData: true, weeklyTrend: range(4).map((i) => ({ weekStart: ['2026-11-23', '2026-11-30', day(7), day(14)][i], avgSyncRate: 68 + i * 3, totalMinutes: 10 + i * 3 })) },
  '/recommendations/next-session': { difficultyLevel: 2, reason: '지난번에 끝까지 잘 했어요.', restTimeSec: 60, targetReps: 12, targetSyncRate: 80 },
  '/goals': [{ id: 1, goalType: 'WEEKLY_SESSIONS', targetValue: 4, currentValue: 3, status: 'IN_PROGRESS', createdAt: `${day(1)}T09:00:00` }],
  '/friends': [{ memberId: 2, username: '민서', attendedToday: true, streak: 4, profileImageUrl: null }, { memberId: 3, username: '도윤', attendedToday: false, streak: 0, profileImageUrl: null }],
  '/friends/nudged-today': [],
  '/groups/mine': [{ id: 1, name: '아침 스쿼트', description: '아침 7시에 함께해요', inviteCode: 'ABCD1234', createdById: 1, createdAt: `${day(1)}T09:00:00` }],
  '/invitations/mine': [],
  '/notifications/unread-count': { count: 2 },
  '/inquiries/unread-count': { count: 0 },
  '/record-questions': { enabled: false }, // 기본은 꺼짐
  '/notices': [{ id: 1, title: '점검 안내', content: '새벽에 잠시 멈춰요.', pinned: true, publishedAt: `${day(10)}T09:00:00` }],
  '/reports/session/7': report,
  '/reports/session/7/verdict-reports': [],
  '/sessions/7/feedback-summary': { sessionId: 7, totalCount: 2, byType: [{ feedbackType: 'BACK_BENT', count: 2, avgSyncRate: 69, maxSyncRate: 70, minSyncRate: 68 }] },
};

const EMPTY = {
  ...FULL,
  '/reports/calendar': { year: 2026, month: 12, consecutiveDays: 0, monthlyExerciseDays: 0, totalAvgSyncRate: 0, records: [] },
  '/reports/daily': { date: day(16), memo: null, mood: null, totalWorkouts: 0, sessions: [] },
  '/reports/weekly-summary': {
    ...FULL['/reports/weekly-summary'], totalCalories: 0, totalMinutes: 0, totalWorkouts: 0, summary: week(totals(0, null), totals(0, null)),
    dailyLogs: DAYS.map((dayOfWeek, i) => ({ dayOfWeek, today: i === 2, workoutMinutes: 0 })), todayDetails: [],
  },
  '/reports/weekly-report': { ...FULL['/reports/weekly-report'], summary: week(totals(0, null), totals(0, null)) },
  '/patterns/intensity-trend': { sufficientData: false, weeklyTrend: [] },
  '/goals': [], '/friends': [], '/groups/mine': [], '/notices': [], '/notifications/unread-count': { count: 0 },
};

/** 앱에 들어가는 데 필요한 조회 — 실패·대기 상태에서도 이것은 답한다. 안 그러면 탭이 아니라 로딩 화면이 찍힌다. */
const GATE = new Set(['/member/consents']);

/** 무엇으로 답할까. body 가 있으면 200, status 만 있으면 그 오류, 'hang' 이면 답하지 않고, 'abort' 면 끊는다. */
export function answer(path, state) {
  if (state !== 'offline' && GATE.has(path)) return { body: FULL[path] };
  if (state === 'loading') return 'hang';
  if (state === 'offline') return 'abort';
  if (path === '/sessions/active' && state !== 'error') return { status: 204 }; // 진행 중인 운동 없음
  if (state === 'error') return { status: 500, body: { message: '서버 오류' } };
  const body = (state === 'empty' ? EMPTY : FULL)[path];
  return body === undefined ? { status: 404, body: { message: `가짜 응답 없음: ${path}` }, missing: true } : { body };
}
