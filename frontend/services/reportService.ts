import api from './api';
import type {
  CalendarMainResponse,
  IntensityTrendResponse,
  WeeklyActivityResponse,
  WeeklyReportResponse,
  DailyActivityResponse,
  SessionReportResponse,
  VerdictReport,
  VerdictReportRequest,
} from '@/types/report';
import type { DailyLogRequest } from '@/utils/dailyLog';

// 백엔드 ExerciseRecordController / ExerciseReportController prefix: /reports
export const reportService = {
  // 메인 달력 (월 단위 기록 점 + 상단 요약카드)
  getCalendar: (year: number, month: number) =>
    api.get<CalendarMainResponse>('/reports/calendar', { params: { year, month } }),

  // 주간 활동 요약 + 오늘 운동 상세
  getWeeklySummary: () =>
    api.get<WeeklyActivityResponse>('/reports/weekly-summary'),

  // 끝난 주의 리포트 + AI 총평. week: 그 주의 아무 날 "YYYY-MM-DD". 이번 주는 400(R002) — getWeeklySummary 를 쓴다
  getWeeklyReport: (week: string) =>
    api.get<WeeklyReportResponse>('/reports/weekly-report', { params: { week } }),

  // 최근 4주 주별 평균 싱크로율·운동 시간 (백엔드 PatternAnalysisController)
  getIntensityTrend: () =>
    api.get<IntensityTrendResponse>('/patterns/intensity-trend'),

  // 특정 날짜 운동 목록 (달력 일자 클릭). date: "YYYY-MM-DD"
  getDaily: (date: string) =>
    api.get<DailyActivityResponse>('/reports/daily', { params: { date } }),

  // 세션 단위 상세 보고서
  getSessionReport: (sessionId: number) =>
    api.get<SessionReportResponse>(`/reports/session/${sessionId}`),

  // 판정 오류 신고 — 이 세션에서 내가 보낸 것 / 보내기(같은 회차에 다시 보내면 이유만 바뀐다)
  getVerdictReports: (sessionId: number) =>
    api.get<VerdictReport[]>(`/reports/session/${sessionId}/verdict-reports`),
  reportVerdict: (sessionId: number, body: VerdictReportRequest) =>
    api.post<VerdictReport>(`/reports/session/${sessionId}/verdict-reports`, body),

  // 운동 일지(메모·기분) 저장. 같은 날이면 덮어쓰고 memo·mood 를 둘 다 대입한다 — 한쪽만 보내면 다른 쪽이 지워지므로
  // 항상 buildDailyLogRequest(utils/dailyLog.ts)로 만든 본문을 보낸다. 응답은 204.
  // 저장된 값은 getDaily 응답의 memo·mood 로 읽는다.
  saveDailyLog: (body: DailyLogRequest) => api.post<void>('/reports/daily-logs', body),
};
