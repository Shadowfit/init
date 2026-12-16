/**
 * 세션 시작 직후의 «세션 없음» 을 몇 초 기다려 주는 판정 — 프레임 경로 둘(usePoseStream·usePoseFrameStream)이 같이 쓴다.
 *
 * 왜: 세션 시작(`POST /exercises/sessions`)은 응답을 먼저 돌려주고, AI 에 «분석 시작»(gRPC StartAnalysis)은 커밋 뒤
 * 비동기로 보낸다(ExerciseAnalysisService.startAnalysis → afterCommit → @Async). 앱의 첫 프레임이 그보다 먼저 닿으면 AI 는
 * `SESSION_NOT_FOUND`·`NO_LEASE` 로 답한다. 예전엔 이 둘을 곧장 치명으로 보고 «운동 세션 연결 끊김» 으로 운동을 멈췄다 —
 * 서버가 붐빌수록(비동기 실행기 대기·기준 동작 조회) 잘 나는 경쟁이다. E1 검증 스크립트는 같은 이유로 이미 재시도한다
 * (ai-server/scripts/e1_walkthrough.py `_NOT_ASSIGNED_YET`).
 *
 * 규칙: 두 사유가 **이어서** {@link SESSION_LINK_GRACE_MS} 동안 계속될 때만 치명이다. 그 사이 한 번이라도 정상 응답이 오면
 * 다시 센다. 워커가 잠깐 재시작돼 재부착되는 동안에도 같은 규칙이 운동을 붙잡아 준다. `UNSUPPORTED_EXERCISE` 는 기다려도
 * 같은 답이라 바로 치명이다.
 *
 * 대가: 정말 끝난 세션이면 끊김 안내가 최대 몇 초 늦다. 그동안의 프레임은 어차피 판정에 못 들어간다.
 */
export const SESSION_LINK_GRACE_MS = 5000;

const WAITABLE = new Set(['NO_LEASE', 'SESSION_NOT_FOUND']);
const ALWAYS_FATAL = new Set(['UNSUPPORTED_EXERCISE']);

export class SessionLinkGrace {
  private since: number | null = null;

  /** 판정에 못 들어간 응답 하나. 세션을 멈춰야 하면 true. */
  onSkip(reason: string | null | undefined, nowMs: number): boolean {
    if (reason && ALWAYS_FATAL.has(reason)) return true;
    if (!reason || !WAITABLE.has(reason)) {
      // 안 보임·빠름 같은 정상 스킵 — 세션은 살아 있다는 뜻이라 기다리던 것도 풀린다.
      this.since = null;
      return false;
    }
    if (this.since == null) this.since = nowMs;
    return nowMs - this.since >= SESSION_LINK_GRACE_MS;
  }

  /** 정상 응답 — 세션이 이어져 있다. */
  onOk(): void {
    this.since = null;
  }

  /** 세션이 바뀌면 처음부터. */
  reset(): void {
    this.since = null;
  }
}
