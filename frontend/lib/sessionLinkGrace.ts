/**
 * «세션 없음» 을 몇 초 기다리고, 안 풀리면 재부착을 불러 보는 판정 — 프레임 경로 둘(usePoseStream·usePoseFrameStream)이 같이 쓴다.
 *
 * 왜: 세션 시작(`POST /exercises/sessions`)은 응답을 먼저 돌려주고, AI 에 «분석 시작»(gRPC StartAnalysis)은 커밋 뒤
 * 비동기로 보낸다(ExerciseAnalysisService.startAnalysis → afterCommit → @Async). 앱의 첫 프레임이 그보다 먼저 닿으면 AI 는
 * `SESSION_NOT_FOUND`·`NO_LEASE` 로 답한다. 예전엔 이 둘을 곧장 치명으로 보고 «운동 세션 연결 끊김» 으로 운동을 멈췄다 —
 * 서버가 붐빌수록(비동기 실행기 대기·기준 동작 조회) 잘 나는 경쟁이다. E1 검증 스크립트는 같은 이유로 이미 재시도한다
 * (ai-server/scripts/e1_walkthrough.py `_NOT_ASSIGNED_YET`).
 *
 * 규칙: 두 사유가 **이어서** {@link SESSION_LINK_GRACE_MS} 동안 계속되면 재부착(POST /sessions/{id}/reattach)을 한 번
 * 부르라고 답한다(`'relink'`). 그 뒤 다시 같은 시간을 기다리고, {@link MAX_RELINKS} 번 다 해도 안 풀리면 그때 치명이다.
 * 그 사이 한 번이라도 정상 응답이 오면 처음부터 다시 센다. `UNSUPPORTED_EXERCISE` 는 기다려도 같은 답이라 바로 치명이다.
 *
 * 왜 재부착인가: AI 워커 하나가 세션 도중 죽으면 entrypoint 가 몇 초 안에 그 워커만 다시 띄우지만, 새 워커는 세션 상태가
 * 없다. 서버의 자동 재부착(#581)은 Spring→AI 호출이 실패해 서킷이 열릴 때만 돌고, 프레임은 앱→nginx→AI 로 직접 가서
 * 서킷이 안 열린다 — 기다리기만 하면 세션은 «세션 없음» 에서 영영 못 돌아온다(2026-12-06 장애 주입 실측:
 * 45초 동안 116번, 세션 FAILED). 앱이 재부착을 한 번 부르면 DB 에서 횟수를 되살려 7초 만에 이어 셌다
 * (loadtest/results/ai-worker-kill-session-2026-12-06/README.md). 재부착은 멱등하다(AI already_active 가드).
 * 시작 직후 경쟁에서 바로 부르지 않는 건, StartAnalysis 가 아직 가는 중일 수 있어서다 — 그건 기다리면 풀린다.
 *
 * 대가: 정말 끝난 세션이면 끊김 안내가 최대 {@link SESSION_LINK_GRACE_MS} × ({@link MAX_RELINKS} + 1) 늦다.
 * 그동안의 프레임은 어차피 판정에 못 들어간다.
 */
export const SESSION_LINK_GRACE_MS = 5000;
/** 한 번 끊긴 동안 재부착을 부르는 최대 횟수 — 워커 재기동(실측 ~6초)이 첫 시도보다 늦어도 두 번째에 닿는다. */
export const MAX_RELINKS = 3;

const WAITABLE = new Set(['NO_LEASE', 'SESSION_NOT_FOUND']);
const ALWAYS_FATAL = new Set(['UNSUPPORTED_EXERCISE']);

/** continue: 계속 보낸다 · relink: 재부착을 한 번 부른다 · stop: 세션을 멈춘다 */
export type LinkVerdict = 'continue' | 'relink' | 'stop';

export class SessionLinkGrace {
  private since: number | null = null;
  private relinks = 0;

  /** 판정에 못 들어간 응답 하나에 대한 판정. */
  onSkip(reason: string | null | undefined, nowMs: number): LinkVerdict {
    if (reason && ALWAYS_FATAL.has(reason)) return 'stop';
    if (!reason || !WAITABLE.has(reason)) {
      // 안 보임·빠름 같은 정상 스킵 — 세션은 살아 있다는 뜻이라 기다리던 것도 풀린다.
      this.since = null;
      this.relinks = 0;
      return 'continue';
    }
    if (this.since == null) this.since = nowMs;
    if (nowMs - this.since < SESSION_LINK_GRACE_MS) return 'continue';
    if (this.relinks >= MAX_RELINKS) return 'stop';
    this.relinks += 1;
    this.since = nowMs; // 재부착이 닿을 시간을 다시 준다
    return 'relink';
  }

  /** 정상 응답 — 세션이 이어져 있다. */
  onOk(): void {
    this.since = null;
    this.relinks = 0;
  }

  /** 세션이 바뀌면 처음부터. */
  reset(): void {
    this.since = null;
    this.relinks = 0;
  }
}
