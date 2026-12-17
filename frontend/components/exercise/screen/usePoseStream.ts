import { useEffect, useRef, type RefObject } from 'react';
import { Platform } from 'react-native';
import type { CameraView } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Alert } from '@/utils/alert';
import { devWarn } from '@/utils/devLog';
import { aiService } from '@/services/aiService';
import { motionRecorder } from '@/lib/motion/recorder';
import { beepKindForResponse, type BeepKind } from '@/utils/beep';
import type { speechForResponse } from '@/utils/speech';
import { exerciseTypeOf } from './exerciseType';
import { lowVisibilityCause } from '@/lib/visibilityCause';
import type { LiveAnalysisActions } from './useLiveAnalysis';
import { SessionLinkGrace } from '@/lib/sessionLinkGrace';

type Args = {
  /** 좌표 입력(usePoseFrameStream)이 세션을 맡았으면 true — 사진을 보내지 않는다. */
  disabled?: boolean;
  cameraRef: RefObject<CameraView | null>;
  exerciseId: number;
  busy: boolean;
  isRecording: boolean;
  setIsRecording: (v: boolean) => void;
  sessionId: number | null;
  sessionNonce: string | null;
  aiWorkerIndex: number | null;
  isForeground: boolean;
  isScreenFocused: boolean;
  offline: boolean;
  live: LiveAnalysisActions;
  beep: (kind: BeepKind) => void;
  say: (r: Parameters<typeof speechForResponse>[0]) => void;
  /** «세션 없음» 이 이어질 때 재부착을 한 번 부른다(useWorkoutSession.relink). */
  relink: () => void;
};

/**
 * ── AI 폴링 (분기 H2) ────────────────────────────────────
 * 운동 중 카메라 프레임을 찍어 AI(/pose)로 보내고, 응답을 화면 상태(useLiveAnalysis)·소리·진동에 반영한다.
 *
 * takePictureAsync 는 셔터·인코딩 비용이 크므로 10fps 는 비현실적.
 * ~3fps (330ms) 로 시작, 실제 디바이스에서 부담되면 더 줄여도 됨.
 * 인증은 세션(sessionId + sessionNonce)으로 한다 — 앱 번들에 토큰이 없다(B-4, aiService.ts 주석).
 */
export function usePoseStream({
  disabled = false, cameraRef, exerciseId, busy, isRecording, setIsRecording, sessionId, sessionNonce, aiWorkerIndex,
  isForeground, isScreenFocused, offline, live, beep, say, relink,
}: Args) {
  // 시작 직후 «세션 없음» 은 AI 배정이 아직 안 끝난 것일 수 있다 — 몇 초 기다리고, 안 풀리면 재부착한다(lib/sessionLinkGrace.ts).
  // effect 밖에 둔다 — 화면·소리 설정 따위로 effect 가 다시 돌아도 재부착 횟수를 잊지 않는다.
  const linkGrace = useRef(new SessionLinkGrace());
  useEffect(() => { linkGrace.current.reset(); }, [sessionId]);

  useEffect(() => {
    // nonce 가 없으면 폴링을 시작하지 않는다 (#187 2단계). 보내봐야 AI 가 전부 버리므로,
    // 프레임을 쏘면서 «세션 없음» 을 반복해 받느니 아예 시작을 안 하는 편이 낫다.
    // 화면이 포커스를 잃었거나 앱이 백그라운드면 폴링 자체를 안 돈다(§2) — 세션은 끝내지
    // 않고 그대로 두며, 돌아오면 이 effect 가 재실행돼 이어서 폴링한다.
    // 오프라인이면 폴링하지 않는다(F2) — 돌아오면 이 effect 가 다시 돌아 이어서 센다.
    if (disabled || busy || !isRecording || sessionId == null || sessionNonce == null || !isForeground || !isScreenFocused || offline) return;

    let cancelled = false;
    // AI가 느려질수록 이전 tick이 안 끝난 채 다음 tick이 겹쳐 쌓이는 걸 막는 가드
    // (백프레셔 부재, 이슈 #554) — 없으면 서버가 느려질수록 in-flight 요청 수가 늘어나
    // 오히려 부하를 더 얹는 방향으로 간다.
    let inFlight = false;
    const exerciseType = exerciseTypeOf(exerciseId);
    // 분석하지 않는 종목이면 프레임을 보내지 않는다(E7) — 이어받기에서 이미 걸러 여기 올 일은 없다.
    if (exerciseType == null) return;
    const intervalMs = 330; // ~3fps — takePictureAsync 부담 고려
    // 2026-10-06 실기기(안드로이드) 첫 시험에서 프레임 간격이 1.3~2초(≈0.6fps)였다 — 카운팅 상수가
    // 3fps 기준이라 이 속도면 횟수를 못 센다. 원인 후보는 takePictureAsync 의 후처리(skipProcessing=false).
    // 끄면 EXIF 방향만 달린 사진이 올라오는데, 서버(cv2.imdecode)가 EXIF 방향을 반영하고 EXIF 가 없어도
    // MediaPipe 검출은 유지됨을 실험으로 확인했다. 기기 검증 전이라 기본은 기존대로 두고 환경변수로 켠다.
    const fastCapture = process.env.EXPO_PUBLIC_FAST_CAPTURE === '1';
    let frameNo = 0;

    const tick = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        let image: string | undefined;
        const captureStartedAt = Date.now();
        let captureMs = 0;
        try {
          const cam = cameraRef.current;
          if (cam) {
            const snap = await cam.takePictureAsync({
              base64: true,
              quality: 0.4, // 분석엔 충분, 페이로드 줄임
              skipProcessing: fastCapture, // false: 분석 좌표계가 기기 회전과 일치하도록 처리(기본)
              shutterSound: false,
            });
            captureMs = Date.now() - captureStartedAt;
            if (snap?.base64) image = snap.base64;
          }
        } catch (e) {
          if (__DEV__) {
            // eslint-disable-next-line no-console
            devWarn('[camera capture]', (e as Error).message);
          }
        }

        if (cancelled) return;
        if (!image) {
          live.setCameraFailed(true);
          return;
        }
        live.setCameraFailed(false);
        try {
          // timestamp_sec 은 더 보내지 않는다 (이슈 #156). 여기서 보내던 Date.now()/1000 은
          // epoch 라 «세션 시작 기준 경과 초» 가 아니었고, 변환하는 곳이 한 군데도 없어 그대로
          // 리포트까지 흘러 시각 표시가 무의미해졌다. 이제 서버가 도착 시각으로 만든다.
          const aiStartedAt = Date.now();
          const res = await aiService.detectPose(
            {
              image,
              exercise_type: exerciseType,
              session_id: sessionId,
              session_nonce: sessionNonce,
            },
            aiWorkerIndex,
          );
          if (cancelled) return;
          const r = res.data;
          // 3D 동작 비교 — 스킵 프레임도 시간 간격을 남기려고 그대로 넣는다(좌표 없으면 lm=null)
          motionRecorder.push(sessionId, {
            atMs: Date.now(),
            landmarks: r.landmarks,
            aspect: r.image_aspect_ratio,
            repCount: r.rep_count,
            lead: r.lunge?.lead_leg ?? null,
          });
          if (__DEV__ && ++frameNo % 5 === 1) {
            // 실기기 시험용 — 5프레임마다 캡처/AI 소요(ms)와 판정 결과를 Metro 터미널에 남긴다.
            // eslint-disable-next-line no-console
            console.log(
              `[frame ${frameNo}] capture=${captureMs}ms ai=${Date.now() - aiStartedAt}ms ` +
                `size=${Math.round(image.length / 1024)}KB fast=${fastCapture} ` +
                `success=${r.success} skip=${r.skip_reason ?? '-'} reps=${r.rep_count ?? '-'}`,
            );
          }
          live.setGotResponse(true);
          live.setAiError(false);
          if (r.lunge) live.setLunge(r.lunge);
          if (r.squat) live.setSquat(r.squat);
          if (r.success === false) {
            if (r.skip_reason !== 'RATE_LIMITED') {
              // RATE_LIMITED 는 건강한 세션에서도 나는 서버의 의도적 스킵이라 «안 보임» 으로 읽지 않는다.
              live.setLastSkip(r.skip_reason ?? null);
              // 서버는 LOW_VISIBILITY 에도 관절 좌표를 실어 보낸다 — 화면 밖인지 흐릿한지 가른다(#596)
              live.setVisibilityCause(r.skip_reason === 'LOW_VISIBILITY' ? lowVisibilityCause(r.landmarks) : null);
            }
            // success 는 «판정에 들어갔는가» 다(#267) — RATE_LIMITED·NO_POSE·LOW_VISIBILITY 는
            // 정상 동작 중에도 나는 스킵이라 폴링을 유지한다. 세션·순서 문제만 치명적이다.
            const verdict = linkGrace.current.onSkip(r.skip_reason, Date.now());
            if (verdict === 'relink') relink();
            if (verdict === 'stop') {
              setIsRecording(false);
              Alert.alert(
                '운동 세션 연결 끊김',
                r.message ?? '세션이 종료됐거나 서버가 재시작됐습니다. 다시 시작해주세요.',
              );
            }
            return;
          }
          linkGrace.current.onOk();
          live.setLastSkip(null);
          if (r.sync_rate != null) live.setSyncRate(Math.round(r.sync_rate));
          if (r.message) {
            live.setCoachingNotice({ message: r.message, success: r.rep_completed === true });
            live.setLastFeedback(null);
          } else if (r.feedback_type) {
            live.setLastFeedback(r.feedback_type);
            live.setCoachingNotice(null);
          }
          // rep 완료 = 성공음, 자세 결함·미인정 = 경고음. 같은 소리가 반복되지 않게 beep() 이 쿨다운을 건다.
          const beepKind = beepKindForResponse(r);
          if (beepKind) beep(beepKind);
          // 무엇인지는 음성으로 — 인정이면 횟수, 미인정이면 이유, 자세 결함이면 템플릿 문장(utils/speech.ts).
          say(r);
          if (r.rep_count != null) live.setRepCount(r.rep_count);
          if (r.rejected_count != null) live.setRejectedCount(r.rejected_count);
          if (r.rejected_reason && Platform.OS !== 'web') {
            // 미인정은 화면을 안 보고 있어도 알 수 있게 짧게 진동한다(안내 문구는 위 coachingNotice 토스트)
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          }
        } catch (e: any) {
          if (!cancelled) {
            live.setAiError(true);
          }
          if (__DEV__) {
            // eslint-disable-next-line no-console
            devWarn('[ai pose] status=', e?.response?.status, e?.message);
          }
        }
      } finally {
        inFlight = false;
      }
    };

    const id = setInterval(tick, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
    // cameraRef·live·setIsRecording·relink 는 렌더마다 같은 값이다(ref, useMemo 묶음, useState setter) — 넣어도 다시 돌지 않는다.
  }, [disabled, busy, isRecording, sessionId, sessionNonce, exerciseId, aiWorkerIndex, isForeground, isScreenFocused, beep, say, offline, cameraRef, live, setIsRecording, relink]);
}
