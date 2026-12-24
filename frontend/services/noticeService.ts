import api from './api';
import type { Notice } from '@/types/notice';

// 백엔드 NoticeController(/notices) — 설계는 docs/tasks/43-notices.md
export const noticeService = {
  // 게시된 것만. 고정한 것 먼저, 그다음 최근 것부터 50건. 본문까지 온다
  list: () => api.get<Notice[]>('/notices').then((res) => res.data),
};
