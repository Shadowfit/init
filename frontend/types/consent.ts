// 백엔드 응답·요청 모양은 api.gen.ts(← api/openapi.json, 백엔드 OpenApiContractTest 가 지킨다)를 그대로 쓴다.
// 손으로 따라 쓰면 DTO 가 바뀌어도 아무 검사도 실패하지 않는다. 여기 남은 interface 는 서버 계약이 아닌 것(화면 상태·JSON 문자열 안쪽 등)이다.
import type { components } from './api.gen';

type S = components['schemas'];

// 백엔드 동의 API (com.shadowfit.dto.consent, ConsentType) — GET·POST /member/consents

export type ConsentType = ConsentItem['type'];

/** 동의 한 건 — «이 종류의 문서를 이 버전으로 동의한다». */
export type ConsentItem = S['ConsentItemDto'];

export type ConsentStatus = S['ConsentStatusDto'];
