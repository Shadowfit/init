/**
 * Sentry 로 보낼 오류를 고르고 서버 로그와 이을 번호를 붙인다(#1421). 개인정보를 지우는 일은 sentryScrub 가 한다.
 * React Native 를 import 하지 않는다 — node 로 바로 시험한다(utils/sentryEvent.test.cjs).
 */
import { scrubEvent } from './sentryScrub';

type HttpError = {
  isAxiosError?: boolean;
  response?: { status?: number; headers?: Record<string, unknown> };
};

// 서버가 만드는 번호의 모양만 받는다 — 헤더에 다른 값이 와도 밖으로 나가지 않게.
const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

function requestIdFrom(headers: unknown): string | undefined {
  const id = (headers as Record<string, unknown> | undefined)?.['x-request-id'];
  return typeof id === 'string' && REQUEST_ID.test(id) ? id : undefined;
}

let lastRequestId: string | undefined;

/** 응답을 받을 때마다 부른다(services/api.ts). 화면이 깨졌을 때 «그 직전에 받은 응답» 을 서버 로그에서 찾는 데 쓴다. */
export function rememberRequestId(headers: unknown): void {
  lastRequestId = requestIdFrom(headers) ?? lastRequestId;
}

/** 고칠 코드가 없는 오류 — 연결이 끊겼거나 시간이 넘어 응답이 없는 것, 로그인이 끝난 것(401). */
export function isExpectedError(error: unknown): boolean {
  const e = error as HttpError | null | undefined;
  if (!e?.isAxiosError) return false;
  return !e.response || e.response.status === 401;
}

/** Sentry 의 beforeSend. 예상한 오류면 null(보내지 않는다). */
// oxlint-disable-next-line typescript/no-explicit-any
export function prepareEvent<E extends Record<string, any>>(event: E, hint?: { originalException?: unknown }): E | null {
  const error = hint?.originalException;
  if (isExpectedError(error)) return null;
  const tags: Record<string, unknown> = { ...event.tags };
  const failed = requestIdFrom((error as HttpError | undefined)?.response?.headers);
  if (failed) tags.request_id = failed;
  if (lastRequestId) tags.last_request_id = lastRequestId;
  return scrubEvent({ ...event, tags });
}
