import api from './api';
import type { Inquiry, InquiryCreateRequest } from '@/types/inquiry';

// 백엔드 InquiryController(/inquiries) — 설계는 docs/tasks/42-inquiry.md
export const inquiryService = {
  // 답변 대기 5건이거나 하루 10건을 넘으면 409 IQ001
  create: (data: InquiryCreateRequest) => api.post<Inquiry>('/inquiries', data),
  // 최근 것부터 100건
  list: () => api.get<Inquiry[]>('/inquiries'),
  unreadCount: () => api.get<{ count: number }>('/inquiries/unread-count'),
  // seenUntil = 화면에 보인 답변 중 가장 늦은 answeredAt. 그 뒤에 달린 답변은 안 읽음으로 남는다
  markRead: (seenUntil: string) => api.post<void>('/inquiries/read', { seenUntil }),
};
