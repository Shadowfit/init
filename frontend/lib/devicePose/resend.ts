/**
 * 좌표 묶음 다시 보내기 (#643).
 *
 * 예전에는 실패한 묶음을 그냥 버렸다(«다시 보내면 서버가 OUT_OF_ORDER 로 버린다»). 그런데 앱은 **한 번에 한 묶음씩** 보내므로
 * 실패한 그 순간 다음 묶음은 아직 안 나갔다 — 실패한 것부터 다시 보내면 순서가 그대로다. 묶음 하나는 최대 10장(≈0.7초)이라
 * 버리면 rep 의 바닥 구간이 통째로 빠질 수 있다.
 *
 * 두 번 세지 않는다: 응답만 잃고 서버는 이미 처리한 경우, 다시 보낸 묶음은 촬영 시각이 앞 것과 같아 서버가 전부
 * OUT_OF_ORDER 로 건너뛴다(횟수·Spring 전송 불변, ai-server tests/test_pose_frames.py ResendAndGapTest). 그 rep 의 소리는
 * 못 내지만 화면 횟수는 응답의 rep_count 로 맞춰진다.
 *
 * 언제 다시 보내나: 응답이 없거나(망 끊김·타임아웃) 5xx·429 일 때. 4xx 는 우리 요청이 틀린 것이라 다시 보내도 같다.
 * 얼마나: 첫 시도를 시작한 지 RESEND_BUDGET_MS 안에서만. 그 사이 새 프레임은 버퍼에 쌓이고(최대 ≈3초, 오래된 것부터 버림),
 * 그보다 오래 붙잡으면 소리가 몇 초씩 늦는다 — 늦은 소리보다 빈 구간이 낫다는 batcher.ts 의 판단과 같다.
 * 타임아웃(8초)으로 실패한 시도는 이미 예산을 넘었으므로 다시 보내지 않는다.
 */
export const RESEND_BUDGET_MS = 2000;
export const RESEND_BACKOFF_MS = [250, 750] as const;

export function isResendable(e: unknown): boolean {
  const status = (e as { response?: { status?: number } } | null)?.response?.status;
  if (status == null) return true; // 응답 없음 — 망 끊김·타임아웃·연결 거절
  return status >= 500 || status === 429;
}

export type ResendDeps = {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** 세션이 끝나거나 바뀌었으면 false — 더 보내지 않는다. */
  stillWanted: () => boolean;
};

export type ResendResult<T> =
  | { ok: true; value: T; attempts: number }
  | { ok: false; error: unknown; attempts: number };

export async function sendWithResend<T>(send: () => Promise<T>, deps: ResendDeps): Promise<ResendResult<T>> {
  const started = deps.now();
  let attempts = 0;
  for (;;) {
    attempts += 1;
    try {
      return { ok: true, value: await send(), attempts };
    } catch (error) {
      const backoff = RESEND_BACKOFF_MS[attempts - 1];
      const giveUp =
        backoff == null ||
        !isResendable(error) ||
        !deps.stillWanted() ||
        deps.now() + backoff - started > RESEND_BUDGET_MS;
      if (giveUp) return { ok: false, error, attempts };
      await deps.sleep(backoff);
      if (!deps.stillWanted()) return { ok: false, error, attempts };
    }
  }
}
