import { useCallback, useEffect, useRef, useState } from 'react';
import { devWarn } from '@/utils/devLog';
import {
  FpsMeter, INITIAL_CHOICE, judge, PROBE_WARMUP_FRAMES, PROBE_WINDOW_MS, SESSION_MIN_INTERVALS,
  type ChoiceState,
} from '@/lib/devicePose/autoSelect';
import { loadChoice, saveChoice } from '@/lib/devicePose/choiceStore';
import { ensurePoseModel, type PoseModelVariant } from '@/lib/devicePose/model';
import type { PoseErrorEvent } from '@/modules/pose-camera';

type Args = {
  /** 폰 방식을 쓸 수 있는 빌드인가(네이티브 모듈이 들었거나, 웹이면 브라우저가 카메라·WebAssembly 를 지원). */
  requested: boolean;
  /** 시험용으로 모델을 못박았으면(EXPO_PUBLIC_POSE_MODEL) 재지 않고 그 모델만 쓴다. */
  forced: PoseModelVariant | null;
  /** 세션이 열려 있는가 — 열려 있는 동안은 방식을 바꾸지 않고 속도만 잰다. */
  sessionActive: boolean;
};

function log(msg: string) {
  if (__DEV__) {
    // eslint-disable-next-line no-console
    console.log(`[device pose choice] ${msg}`);
  }
}

/**
 * ── 기기별 입력 방식 자동 선택 (온디바이스 설계 3단계) ─────────
 * 저장한 결과가 있으면 그대로 쓰고, 없으면 세션 전 미리보기에서 full 로 초당 장수를 재 → 모자라면 lite 로 다시 재 →
 * 그래도 모자라면 미지원(lib/devicePose/autoSelect.ts 의 기준). 세션 동안에도 재서, 모자라면 **다음 세션부터** 내린다.
 * 사진 방식은 2026-12-20 걷어냈다 — 미지원이면 화면이 «이 기기는 지원하지 않아요» 를 띄운다.
 *
 * choice 가 null 이면 저장한 결과를 읽는 중이다 — 화면은 폰 방식 카메라를 띄워 둔다.
 * onPoseTick·onReady·onPoseError 는 PoseCameraView 의 같은 이름 이벤트마다 불러야 한다.
 */
export function useDevicePoseChoice({ requested, forced, sessionActive }: Args) {
  const [state, setState] = useState<ChoiceState | null>(null);
  const [model, setModel] = useState<{ variant: PoseModelVariant; path: string } | null>(null);
  // 모델을 못 받았다(네트워크) — 기기 탓이 아니라 미지원으로 굳히지 않고, 화면이 «다시 시도» 를 띄운다.
  const [modelError, setModelError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const stateRef = useRef(state);
  stateRef.current = state;
  const sessionRef = useRef(sessionActive);
  sessionRef.current = sessionActive;
  const probe = useRef(new FpsMeter(PROBE_WARMUP_FRAMES));
  const session = useRef(new FpsMeter(PROBE_WARMUP_FRAMES));
  /**
   * 지금 고른 모델이 네이티브에서 열렸는가(onReady). 그 전 프레임은 재지 않는다 — 다른 모델을 받는 동안·다시 만드는 동안의
   * 프레임은 옛 모델이 낸 것이라, full 속도가 lite 속도로 잘못 잡힌다(2026-12-11 에뮬레이터에서 실제로 났다).
   */
  const ready = useRef(false);
  /** 세션 중에 난 판단(모델을 못 여는 기기) — 세션이 끝나면 적용한다. */
  const deferred = useRef<ChoiceState | null>(null);

  const apply = useCallback((next: ChoiceState, why: string) => {
    const prev = stateRef.current;
    probe.current.reset();
    if (prev && prev.choice === next.choice && prev.settled === next.settled) return;
    log(`${prev?.choice ?? '-'} → ${next.choice}${next.settled ? ' (저장)' : ' (재는 중)'} — ${why}`);
    stateRef.current = next;
    setState(next);
    if (next.settled && forced == null) saveChoice(next.choice, next.fps);
  }, [forced]);

  // 처음: 못박은 모델 → 저장한 결과 → 처음부터 재기.
  useEffect(() => {
    if (!requested) return;
    if (forced) {
      setState({ choice: forced, settled: true, fps: null });
      return;
    }
    let cancelled = false;
    loadChoice().then((stored) => {
      if (cancelled) return;
      if (stored) {
        log(`저장한 선택 ${stored.choice} (${stored.fps ?? '?'}fps) 사용`);
        setState({ choice: stored.choice, settled: true, fps: stored.fps });
      } else {
        log('저장한 선택 없음 — full 부터 잰다');
        setState(INITIAL_CHOICE);
      }
    });
    return () => { cancelled = true; };
  }, [requested, forced]);

  // 고른 모델 준비. 못 받으면(네트워크) modelError 를 세운다 — 기기 탓이 아니라 선택은 그대로 두고 저장하지 않는다.
  const variant: PoseModelVariant | null = state && state.choice !== 'unsupported' ? state.choice : null;
  useEffect(() => {
    if (!variant) return;
    let cancelled = false;
    ensurePoseModel(variant)
      .then((path) => { if (!cancelled) setModel({ variant, path }); })
      .catch((e: Error) => {
        if (cancelled) return;
        devWarn('[device pose] 모델 준비 실패:', e.message);
        setModelError(e.message || '모델을 받지 못했어요');
      });
    return () => { cancelled = true; };
  }, [variant, retryKey]);

  // 오류는 «다시 시도» 를 누를 때 지운다(effect 안에서 지우면 렌더가 한 번 더 돈다 — oxlint set-state-in-effect).
  // 모델 경로도 비운다 — 파일은 이미 있고 WASM 만 못 받았으면 경로가 그대로라, 안 비우면 카메라 뷰가 다시 만들지 않는다.
  const retryModel = useCallback(() => {
    setModel(null);
    setModelError(null);
    setRetryKey((k) => k + 1);
  }, []);

  // 세션이 열리면 미리보기 측정을 접고 세션 측정을 시작한다. 닫히면 세션 동안 잰 속도로 판단한다.
  useEffect(() => {
    if (sessionActive) {
      probe.current.reset();
      session.current.reset();
      return;
    }
    const s = session.current;
    const pending = deferred.current;
    deferred.current = null;
    const cur = stateRef.current;
    if (pending) apply(pending, '세션 중 생긴 문제');
    else if (cur && s.intervals >= SESSION_MIN_INTERVALS && s.fps != null) {
      log(`세션 동안 ${s.fps.toFixed(1)}fps (${cur.choice})`);
      apply(judge(cur, s.fps), `세션 동안 ${s.fps.toFixed(1)}fps`);
    }
    s.reset();
  }, [sessionActive, apply]);

  const modelPath = model && model.variant === variant ? model.path : null;
  useEffect(() => {
    ready.current = false;
    probe.current.reset();
  }, [modelPath]);

  const onReady = useCallback(() => {
    ready.current = true;
    probe.current.reset();
  }, []);

  const onPoseTick = useCallback((tMs: number) => {
    const cur = stateRef.current;
    if (!cur || cur.choice === 'unsupported' || !ready.current) return;
    if (sessionRef.current) {
      session.current.push(tMs);
      return;
    }
    if (cur.settled || forced) return;
    const p = probe.current;
    p.push(tMs);
    if (p.spanMs >= PROBE_WINDOW_MS && p.fps != null) apply(judge(cur, p.fps), `미리보기 ${p.fps.toFixed(1)}fps`);
  }, [apply, forced]);

  // 모델을 열지 못하는 기기(그래프 생성 실패)는 미지원으로 굳힌다. 추론 한 번 실패는 네이티브가 CPU 로 다시 만든다.
  const onPoseError = useCallback((e: { nativeEvent: PoseErrorEvent }) => {
    if (e.nativeEvent.code === 'RUNTIME_DOWNLOAD_FAILED') {
      // 네트워크 문제다 — 미지원으로 저장하면 연결이 돌아와도 14일 동안 «지원하지 않는 기기» 로 남는다(2026-12-25).
      setModelError(e.nativeEvent.message);
      return;
    }
    if (e.nativeEvent.code !== 'MODEL_LOAD_FAILED' || forced) return;
    const next: ChoiceState = { choice: 'unsupported', settled: true, fps: null };
    if (sessionRef.current) deferred.current = next;
    else apply(next, `모델 열기 실패: ${e.nativeEvent.message}`);
  }, [apply, forced]);

  return {
    /** null = 저장한 결과를 읽는 중. */
    choice: requested ? (state?.choice ?? null) : ('unsupported' as const),
    /** choice 가 unsupported 인 이유. 속도를 잰 적이 없으면 모델을 열지 못한 것이다. */
    unsupportedReason: !requested ? ('no_module' as const) : state?.fps == null ? ('model_failed' as const) : ('too_slow' as const),
    variant,
    modelPath,
    /** 모델을 못 받았으면 그 이유(네트워크). retryModel 로 다시 받는다. */
    modelError: variant ? modelError : null,
    retryModel,
    probing: state != null && !state.settled && state.choice !== 'unsupported',
    onPoseTick,
    onReady,
    onPoseError,
  };
}
