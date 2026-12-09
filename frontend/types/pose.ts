// AI 서버(FastAPI) app/models/pose.py 매칭 — POST /api/v1/pose
import type { FeedbackType } from './feedback';

// AI 가 돌려주는 자세 결함 유형 (백엔드 FeedbackType 8종과 동일)
export type AiFeedbackType = FeedbackType;

/** 미인정 사유(2026-10-21) — AI squat_counter 와 백엔드 리포트가 같은 코드를 쓴다 */
export type RejectReason = 'DEPTH_NOT_CONFIRMED' | 'SPLIT_STANCE';
export const REJECT_REASON_LABEL: Record<RejectReason, string> = {
  DEPTH_NOT_CONFIRMED: '바닥 자세 미확인',
  SPLIT_STANCE: '런지 자세',
};

export interface LungeProgress {
  phase: 'calibrating' | 'ready' | 'descending' | 'returning';
  lead_leg: 'left' | 'right' | null;
  left_reps: number;
  right_reps: number;
  unassigned_reps: number;
  guidance: string;
  score_available: boolean;
}

// 스쿼트 카운터의 현재 단계 (AI SquatProgress). 화면이 «준비됐는지/지금 뭘 해야 하는지»를 보여준다.
//   waiting_for_standing  똑바로 선 자세를 아직 못 봤다
//   ready                 준비 완료 — 스쿼트를 시작해도 된다
//   descending·bottom     동작 중
export interface SquatProgress {
  stage: string;
  guidance: string;
}

// 실시간 포즈 감지 요청
export interface PoseDetectRequest {
  image: string; // base64 인코딩 프레임
  exercise_type: string; // 'squat' | 'lunge' | 'plank' ... (AI는 squat 구현)
  session_id: number;
  // 세션 소유권 비밀값 (이슈 #187). 세션 시작 응답의 sessionNonce 를 그대로 싣는다.
  // 없거나 틀리면 AI 가 프레임을 버리는데, 응답은 «세션 없음» 과 같은 모양이라
  // 클라에서는 «세션이 죽었다» 로 보인다 — 그게 의도다(살아있는 세션 열거를 막는다).
  session_nonce: string;
  // timestamp_sec 은 제거했다 (이슈 #156). 프레임 시각은 서버가 도착 시각으로 만든다 —
  // 여기서 보내던 Date.now()/1000 은 epoch 라 「세션 시작 기준 경과 초」가 아니었고,
  // 변환 없이 리포트까지 흘러 시각 표시가 무의미해졌다. AI 는 이 필드가 와도 읽지 않는다.
}

// 실시간 포즈 감지 응답
// AI 는 완료/깊이 미확인 스쿼트 안내를 message 로 보낸다. feedback_type 은 현재
// PoseResponse 에 없으므로 향후 구조화 유형을 추가할 때까지 optional 호환 필드다.
// 프레임이 판정에 못 들어간 사유 (이슈 #267). AI PoseSkipReason 과 1:1 이다.
//   RATE_LIMITED         서버가 의도적으로 잘랐다 — 세션이 건강해도 나온다
//   NO_POSE·LOW_VISIBILITY   입력 문제 — 프레임은 왔는데 쓸 수가 없다
//   TARGET_CHANGED       다른 사람(또는 거울 속 모습)으로 넘어간 것으로 보인다 — 진행 중 시도 무효
//   NO_LEASE·SESSION_NOT_FOUND·UNSUPPORTED_EXERCISE   세션 순서·상태 문제
export type PoseSkipReason =
  | 'RATE_LIMITED'
  | 'NO_POSE'
  | 'LOW_VISIBILITY'
  | 'TARGET_CHANGED'
  // 좌표 입력(/pose/frames, 온디바이스) 전용 — 촬영 시각·화면비 규칙 위반
  | 'OUT_OF_ORDER'
  | 'TOO_DENSE'
  | 'ASPECT_CHANGED'
  | 'NO_LEASE'
  | 'SESSION_NOT_FOUND'
  | 'UNSUPPORTED_EXERCISE';

export interface PoseDetectResponse {
  // 🔴 «판정에 들어갔는가» 다 (이슈 #267 에서 의미가 좁혀졌다). «요청이 처리됐는가» 가 아니다.
  //
  // 예전에는 유입 상한 드롭·가시성 부족 스킵이 success=true 로 와서, 200 이나 success 를 세면
  // 정상으로 보이는데 판정에 들어간 프레임은 0 일 수 있었다(#196 이 그렇게 오독했다).
  //
  // ⚠️ 지금 exercise.tsx 는 이 필드를 안 읽는다 — sync_rate·rep_count 만 본다. 그래서 계약이
  //    바뀌어도 화면은 그대로다(스켈레톤은 landmarks 로 그리고, 그 필드는 스킵에도 채워 온다).
  //    「판정이 한 번도 안 됐다」를 사용자에게 알리려면 여기를 읽는 것이 시작점이다.
  success: boolean;
  // success=false 일 때만 채워진다.
  skip_reason?: PoseSkipReason | null;
  // MediaPipe 랜드마크 33개 — 스킵 프레임에도 채워 온다. 3D 동작 비교(lib/motion)가 운동 중 모아 둔다.
  // x·y 는 이미지 너비·높이 기준 0~1, z 는 단안 추정 깊이(비교에 쓰지 않는다), visibility 0~1.
  landmarks?: Array<{ index: number; x: number; y: number; z: number; visibility: number }> | null;
  // 서버가 디코딩한 이미지의 너비/높이 — 랜드마크 x 를 y 와 같은 길이 단위로 돌리는 데 필요하다(구버전 서버는 없음).
  image_aspect_ratio?: number | null;
  sync_rate?: number | null;
  rep_count?: number | null;
  rep_completed?: boolean;
  // 이 세션의 «미인정» 시도 수(2026-10-21, 스쿼트) — 내려갔다 올라왔지만 1회로 인정되지 않은 시도.
  // 횟수엔 안 들어가고 리포트 점수에만 들어간다. 구버전 서버는 없음.
  rejected_count?: number | null;
  // 이번 프레임에서 시도가 미인정됐을 때만 채워진다 — 사유 코드. 안내 문구는 message 에 온다.
  rejected_reason?: RejectReason | null;
  lunge?: LungeProgress | null;
  squat?: SquatProgress | null;
  feedback_type?: AiFeedbackType | null;
  angles?: number[] | null;
  message?: string | null;
}

// ── 좌표 입력(/pose/frames, 온디바이스 설계 2단계) ──
// 폰이 MediaPipe 로 찾은 관절을 묶어 보낸다. 판정(횟수·싱크로율·리포트)은 서버가 사진 경로와 똑같이 한다.

/** 33 × [x, y, z, visibility]. 위가 위인 원본 이미지 기준 0~1, 전면 카메라도 반전 안 함. */
export type DeviceLandmarkTuple = [number, number, number, number];

export interface DeviceFrame {
  /** 촬영 시각(단조 시계, ms). 서버가 세션 첫 프레임을 0 으로 옮긴다. */
  t_ms: number;
  /** 사람을 못 찾은 프레임은 null 로 보낸다 — 빼면 진행 중 시도가 무효 처리되지 않는다. */
  lm: DeviceLandmarkTuple[] | null;
}

export type DevicePoseModel = 'blazepose_lite' | 'blazepose_full' | 'blazepose_heavy';

export interface PoseFramesRequest {
  session_id: number;
  session_nonce: string;
  source: 'device';
  pose_model: DevicePoseModel;
  image_aspect_ratio: number;
  frames: DeviceFrame[];
}

/** 묶음 안에서 일어난 일 — 일어난 순서대로 온다. 앱이 차례로 재생한다(소리·음성·진동). */
export interface FrameEvent {
  t_ms: number;
  type: 'REP_COMPLETED' | 'REJECTED' | 'COACHING';
  rep_count?: number | null;
  sync_rate?: number | null;
  reason?: RejectReason | null;
  message?: string | null;
}

export interface PoseFramesResponse {
  /** false 면 묶음 전체를 거절했다(세션 문제) — 모양은 /pose 의 «세션 없음» 과 같다. */
  success: boolean;
  skip_reason?: PoseSkipReason | null;
  message?: string | null;
  accepted: number;
  skipped: Array<{ t_ms: number; reason: PoseSkipReason }>;
  events: FrameEvent[];
  /** 묶음 마지막 프레임 직후 상태(화면 표시용). */
  rep_count?: number | null;
  rejected_count?: number | null;
  squat?: SquatProgress | null;
  lunge?: LungeProgress | null;
  sync_rate?: number | null;
}
