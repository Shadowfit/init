import * as React from 'react';
import { View } from 'react-native';
import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { PoseCameraViewProps, PoseErrorEvent } from './PoseCamera.types';
import { isDownloadFailure, nextTimestamp, shouldProcess, toPoseFrameEvent } from './webFrame';

/**
 * 웹판 PoseCameraView — 브라우저에서 MediaPipe Tasks Vision(WASM)으로 관절을 찾는다(2026-12-17).
 *
 * 네이티브(android/.../PoseCameraView.kt, ios/PoseCameraView.swift)와 **같은 이벤트**를 낸다. 그래서 그 뒤(usePoseFrameStream·
 * 기기 자동 선택·POST /pose/frames)는 앱과 같은 코드가 돈다. 예전에는 웹이 사진 방식(POST /pose, 서버 MediaPipe)만 됐다 —
 * 웹을 실제로 쓰므로, 웹에 이 경로가 없으면 서버의 사진 경로를 걷어낼 수 없다(docs/adr/0014).
 *
 * - 라이브러리 판은 안드로이드와 같은 0.10.35(`com.google.mediapipe:tasks-vision:0.10.35`). 설정도 같다(VIDEO 모드, 신뢰도 0.5 셋).
 * - WASM 은 기본으로 jsDelivr 의 같은 판에서 받는다. 직접 올리려면 EXPO_PUBLIC_MEDIAPIPE_WASM_BASE 에 그 폴더 주소를 준다
 *   (node_modules/@mediapipe/tasks-vision/wasm 을 그대로 올리면 된다). 페이지에 CSP 가 있으면 그 출처와 'wasm-unsafe-eval' 이 필요하다.
 * - GPU 위임을 먼저 시도하고, 만들기나 실행에 실패하면 CPU 로 다시 만든다(안드로이드와 같다).
 * - 미리보기는 전면 카메라면 거울로 그린다. 좌표는 반전하지 않은 원본 기준이다.
 */
const TASKS_VISION_VERSION = '0.10.35';
const WASM_BASE =
  process.env.EXPO_PUBLIC_MEDIAPIPE_WASM_BASE || `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;

/** 이 브라우저에서 쓸 수 있는가 — 카메라 API 와 WebAssembly 가 있어야 한다. 없으면 앱은 «지원하지 않아요» 를 띄운다. */
export function isPoseCameraAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof WebAssembly === 'object' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

type Delegate = 'GPU' | 'CPU';

/** WASM 파일이 있는 곳에 지금 닿는가. 모델을 못 열었을 때만 부른다. */
async function wasmReachable(): Promise<boolean> {
  const { FilesetResolver } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  return (await fetch(fileset.wasmBinaryPath, { method: 'HEAD', cache: 'no-store' })).ok;
}

async function createLandmarker(modelPath: string, delegate: Delegate, numPoses: number): Promise<PoseLandmarker> {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  const lm = await PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: modelPath, delegate },
    runningMode: 'VIDEO',
    numPoses,
    // 서버 MediaPipe 설정과 같은 값(ai-server config POSE_MIN_*_CONFIDENCE) — 네이티브와 같다.
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  // 빈 캔버스로 한 번 미리 돌린다. GPU 는 첫 추론에서 셰이더를 준비하느라 수 초 멈춘다(2026-12-17 Chromium·내장 GPU: 첫 프레임
  // 7.8초 → 미리 돌린 뒤 0.1초). 준비(onReady) 전에 치르게 해 운동 중 첫 프레임이 멈추지 않게 하고, «만들 때는 되고 돌릴 때
  // 실패하는» GPU 도 여기서 걸러 CPU 로 내려가게 한다. 시각 1 — 카메라 프레임은 performance.now() 라 이보다 늘 크다.
  try {
    const warm = document.createElement('canvas');
    warm.width = 64;
    warm.height = 64;
    lm.detectForVideo(warm, 1);
  } catch (e) {
    lm.close();
    throw e;
  }
  return lm;
}

export default function PoseCameraView({
  active,
  facing = 'front',
  modelPath,
  targetFps = 15,
  maxPoses = 2,
  onPose,
  onReady,
  onPoseError,
  restartKey = 0,
  style,
  children,
  ...viewProps
}: PoseCameraViewProps) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const landmarkerRef = React.useRef<{ lm: PoseLandmarker; delegate: Delegate; path: string } | null>(null);
  const gpuBrokenRef = React.useRef(false);
  // 이벤트 콜백은 렌더마다 바뀌어도 루프를 다시 만들지 않게 ref 로 든다.
  const cb = React.useRef({ onPose, onReady, onPoseError });
  React.useLayoutEffect(() => {
    cb.current = { onPose, onReady, onPoseError };
  });
  const emitError = React.useCallback((code: PoseErrorEvent['code'], message: string) => {
    cb.current.onPoseError?.({ nativeEvent: { code, message } });
  }, []);

  /** 모델을 못 열었다 — 프로그램을 못 받은 것(다시 시도하면 된다)과 기기가 못 돌리는 것을 갈라 올린다. */
  const emitLoadFailure = React.useCallback(async (e: unknown, stillWanted: () => boolean) => {
    const download = await isDownloadFailure(e, wasmReachable);
    if (!stillWanted()) return;
    const message = e instanceof Error ? e.message : '';
    if (download) emitError('RUNTIME_DOWNLOAD_FAILED', message || '관절 찾기 프로그램을 받지 못했습니다');
    else emitError('MODEL_LOAD_FAILED', message || '관절 모델을 불러오지 못했습니다');
  }, [emitError]);

  // ── 모델: modelPath 가 바뀌면(full ↔ lite) 새로 만든다 ─────────────────────
  React.useEffect(() => {
    if (!modelPath) return;
    let cancelled = false;
    (async () => {
      const delegates: Delegate[] = gpuBrokenRef.current ? ['CPU'] : ['GPU', 'CPU'];
      let gpuFailed = false;
      for (const delegate of delegates) {
        try {
          const lm = await createLandmarker(modelPath, delegate, maxPoses);
          if (cancelled) {
            lm.close();
            return;
          }
          landmarkerRef.current?.lm.close();
          landmarkerRef.current = { lm, delegate, path: modelPath };
          // GPU 탓으로 보는 것은 CPU 로는 됐을 때뿐이다 — 둘 다 실패면 못 받은 것일 수 있어, 다시 시도할 때 GPU 부터 해 본다.
          if (gpuFailed) gpuBrokenRef.current = true;
          cb.current.onReady?.({ nativeEvent: { delegate } });
          return;
        } catch (e) {
          if (delegate === 'CPU') await emitLoadFailure(e, () => !cancelled);
          else gpuFailed = true;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [modelPath, maxPoses, emitLoadFailure]);

  // 화면을 떠나면 모델도 닫는다.
  React.useEffect(
    () => () => {
      landmarkerRef.current?.lm.close();
      landmarkerRef.current = null;
    },
    [],
  );

  // ── 카메라 + 프레임 루프: active 동안만 ───────────────────────────────────
  React.useEffect(() => {
    if (!active) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    let lastTs = 0;
    let lastProcessed: number | null = null;
    // 이 효과가 붙인 비디오 — 정리할 때 ref 가 바뀌어 있어도 같은 것을 멈춘다.
    const videoEl = videoRef.current;

    const loop = () => {
      if (stopped) return;
      raf = requestAnimationFrame(loop);
      const video = videoRef.current;
      const held = landmarkerRef.current;
      if (!video || !held || video.readyState < 2 || video.videoWidth === 0) return;
      const now = performance.now();
      if (!shouldProcess(now, lastProcessed, targetFps)) return;
      lastProcessed = now;
      const tMs = nextTimestamp(lastTs, now);
      lastTs = tMs;
      try {
        const started = performance.now();
        const result = held.lm.detectForVideo(video, tMs);
        const inferMs = performance.now() - started;
        cb.current.onPose?.({
          nativeEvent: toPoseFrameEvent(result.landmarks, tMs, video.videoWidth, video.videoHeight, inferMs),
        });
      } catch (e) {
        // GPU 가 만들 때는 되고 돌릴 때 실패하는 환경이 있다 — 안드로이드처럼 CPU 로 다시 만들어 이어 간다.
        if (held.delegate === 'GPU' && !gpuBrokenRef.current) {
          gpuBrokenRef.current = true;
          landmarkerRef.current = null;
          held.lm.close();
          createLandmarker(held.path, 'CPU', maxPoses)
            .then((lm) => {
              if (stopped) return lm.close();
              landmarkerRef.current = { lm, delegate: 'CPU', path: held.path };
              cb.current.onReady?.({ nativeEvent: { delegate: 'CPU' } });
            })
            .catch((err: unknown) => emitLoadFailure(err, () => !stopped));
        } else {
          emitError('INFERENCE_FAILED', (e as Error).message || '관절 찾기에 실패했습니다');
        }
      }
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: facing === 'front' ? 'user' : 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (stopped || !videoEl) return;
        videoEl.srcObject = stream;
        await videoEl.play();
        raf = requestAnimationFrame(loop);
      } catch (e) {
        if (!stopped) emitError('CAMERA_FAILED', (e as Error).message || '카메라 연결에 실패했습니다');
      }
    })();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      if (videoEl) videoEl.srcObject = null;
    };
  }, [active, facing, targetFps, maxPoses, restartKey, emitError, emitLoadFailure]);

  return (
    <View style={style} {...viewProps}>
      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: facing === 'front' ? 'scaleX(-1)' : undefined,
        }}
      />
      {children}
    </View>
  );
}
