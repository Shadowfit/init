import api from './api';
import type { components } from '@/types/api.gen';

type S = components['schemas'];
export type AppEventBatch = S['AppEventBatchDto'];

// 백엔드 AppEventController — 선택 동의한 회원의 이벤트만 저장한다(#1452).
export const appEventService = {
  /** 모아 둔 이벤트를 보낸다(한 번에 50개까지). 같은 eventId 는 다시 보내도 한 번만 저장된다. */
  send: (batch: AppEventBatch) => api.post<void>('/app-events', batch),
};
