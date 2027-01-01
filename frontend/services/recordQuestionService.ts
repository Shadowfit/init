import api from './api';
import type { RecordAnswer, RecordQuestionStatus } from '@/types/recordQuestion';

// 백엔드 RecordQuestionController(/record-questions) — docs/decisions/record-question.md
export const recordQuestionService = {
  // 기본은 꺼짐. 꺼져 있으면 앱은 입구를 보이지 않는다
  status: () => api.get<RecordQuestionStatus>('/record-questions'),
  // 하루 한도를 넘으면 429 RQ002, 답할 수 없으면 503 RQ001
  ask: (question: string) => api.post<RecordAnswer>('/record-questions', { question }),
};
