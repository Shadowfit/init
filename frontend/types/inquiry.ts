import type { components } from './api.gen';

type S = components['schemas'];

/* ── 1:1 문의 (InquiryDto) ── */
export type Inquiry = S['InquiryDto'];
export type InquiryCreateRequest = S['InquiryCreateRequestDto'];
export type InquiryCategory = InquiryCreateRequest['category'];
export type InquiryDiagnostics = S['InquiryDiagnostics'];
