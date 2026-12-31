import type { ExerciseKind } from '@/components/exercise/screen/exerciseType';
import type { DeviceLandmark } from '@/modules/pose-camera';

/**
 * 운동 시작 전 카메라 위치 확인 — 기기가 찾은 좌표만으로 «전신이 보이는가», «정면은 아닌가» 를 본다. 서버에 보내지 않는다.
 *
 * 전신: 서버가 횟수를 셀 때 요구하는 관절·신뢰도와 같다(스쿼트는 한쪽 다리, 런지는 양쪽 다리와 발, 푸시업은 한쪽 팔과 골반).
 * 푸시업은 엎드린 뒤에야 시작한다 — 서서 통과하면 엎드렸을 때 화면 밖으로 나갈 수 있다.
 * 거기에 머리가 화면 안에 있는지를 더 본다 — 서면 머리가 잘리는 위치를 거르려는 것이다.
 *
 * 정면: 두 어깨의 앞뒤 차이로 몸이 돌아간 각도를 잰다(0도 = 정면, 90도 = 옆). 횟수 정확도 영상으로 재니 45도·옆으로 찍은
 * 11개는 중앙값이 모두 69도를 넘었고, 정면·뒤 5개 중 2개가 45도 아래였다. 그래서 «확실한 정면» 만 잡고, 못 잡은 정면은
 * 운동 중 안내(서버)가 맡는다. «방향이 맞아요» 라고는 말하지 않는다.
 *
 * 아래 숫자는 모두 Claude 선택(사용자 미확정)이다. 근거: docs/decisions/camera-position-check.md
 */
export const FRONT_YAW_DEG = 45;
/** 이만큼 이어서 괜찮으면 시작한다 — 지나가며 잠깐 보인 것과 자리 잡은 것을 가른다. */
export const HOLD_MS = 2000;
/** 전신은 보이는데 정면으로 판단한 채 이만큼 지나면 그냥 시작한다 — 판단이 틀려도 폰까지 되돌아오지 않게. */
export const FRONT_GIVE_UP_MS = 12000;
/** 한 프레임 튐을 무시하려고 최근 이만큼을 모아 본다. */
const WINDOW_MS = 1000;
/** 이보다 오래 프레임이 끊기면 처음부터 다시 본다(앱 전환·카메라 멈춤). */
const MAX_GAP_MS = 1500;
const MIN_OK_RATIO = 0.8;

export type CameraCheckStatus = 'WAITING' | 'NO_PERSON' | 'OUT_OF_FRAME' | 'UNCLEAR' | 'NOT_PLANK' | 'FRONT' | 'OK';
type BodyVerdict = Exclude<CameraCheckStatus, 'WAITING' | 'FRONT'>;

const NOSE = 0;
const SQUAT_CHAINS = [[11, 23, 25, 27], [12, 24, 26, 28]];
const LUNGE_JOINTS = [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];

const PUSH_UP_CHAINS = [[11, 13, 15, 23], [12, 14, 16, 24]];
/** 어깨→골반 선이 바닥과 이루는 각이 이보다 크면 엎드린 게 아니다. 서버(analyzer_registry 의 max_torso_slope)와 같은 값. */
export const PLANK_MAX_SLOPE_DEG = 45;

const CHAINS: Record<ExerciseKind, number[][]> = { squat: SQUAT_CHAINS, lunge: [LUNGE_JOINTS], push_up: PUSH_UP_CHAINS };

const inFrame = (p: DeviceLandmark) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;

export function judgeBody(pose: DeviceLandmark[] | null, kind: ExerciseKind, aspect = 1): BodyVerdict {
  if (!pose || pose.length < 33) return 'NO_PERSON';
  const chains = CHAINS[kind];
  const minVisibility = kind === 'squat' ? 0.55 : 0.6;
  const framed = inFrame(pose[NOSE]) ? chains.filter((chain) => chain.every((i) => inFrame(pose[i]))) : [];
  if (framed.length === 0) return 'OUT_OF_FRAME';
  const clear = framed.filter((chain) => chain.every((i) => pose[i][3] >= minVisibility));
  if (clear.length === 0) return 'UNCLEAR';
  if (kind === 'push_up' && !clear.some(([shoulder, , , hip]) => slopeDeg(pose[shoulder], pose[hip], aspect) <= PLANK_MAX_SLOPE_DEG)) return 'NOT_PLANK';
  return 'OK';
}

/** 두 점을 잇는 선이 바닥과 이루는 각(도). 0 = 누움, 90 = 섬. */
function slopeDeg(a: DeviceLandmark, b: DeviceLandmark, aspect: number): number {
  return (Math.atan2(Math.abs(a[1] - b[1]), Math.abs(a[0] - b[0]) * aspect) * 180) / Math.PI;
}

/** 몸이 카메라에서 돌아간 각도(도). 0 = 정면이나 뒤, 90 = 옆. */
export function shoulderYaw(pose: DeviceLandmark[], aspect: number): number {
  // z 는 x 와 같은 단위(이미지 너비)라 화면 비율은 약분된다.
  const [l, r] = [pose[11], pose[12]];
  return aspect > 0 ? (Math.atan2(Math.abs(l[2] - r[2]), Math.abs(l[0] - r[0])) * 180) / Math.PI : 90;
}

type Sample = { t: number; body: BodyVerdict; yaw: number | null };
export type CameraCheckResult = { status: CameraCheckStatus; pass: boolean };

/** 프레임을 하나씩 받아 지금 상태와 «이제 시작해도 되는가» 를 돌려준다. */
export class CameraCheckTracker {
  private samples: Sample[] = [];
  private okSince: number | null = null;
  private frontSince: number | null = null;

  constructor(private readonly kind: ExerciseKind) {}

  push(t: number, pose: DeviceLandmark[] | null, aspect: number): CameraCheckResult {
    const last = this.samples[this.samples.length - 1];
    if (last && (t < last.t || t - last.t > MAX_GAP_MS)) this.reset();
    const body = judgeBody(pose, this.kind, aspect);
    this.samples.push({ t, body, yaw: body === 'OK' && pose ? shoulderYaw(pose, aspect) : null });
    this.samples = this.samples.filter((s) => t - s.t <= WINDOW_MS);

    const status = this.status(t);
    this.okSince = status === 'OK' ? (this.okSince ?? t) : null;
    this.frontSince = status === 'FRONT' ? (this.frontSince ?? t) : null;
    const pass =
      (this.okSince != null && t - this.okSince >= HOLD_MS) ||
      (this.frontSince != null && t - this.frontSince >= FRONT_GIVE_UP_MS);
    return { status, pass };
  }

  private reset() {
    this.samples = [];
    this.okSince = null;
    this.frontSince = null;
  }

  private status(t: number): CameraCheckStatus {
    if (t - this.samples[0].t < WINDOW_MS / 2) return 'WAITING';
    const yaws = this.samples.flatMap((s) => (s.yaw == null ? [] : [s.yaw])).sort((a, b) => a - b);
    if (yaws.length / this.samples.length >= MIN_OK_RATIO) {
      return yaws[Math.floor(yaws.length / 2)] < FRONT_YAW_DEG ? 'FRONT' : 'OK';
    }
    // 가장 많이 나온 문제를 말한다.
    const count = (v: BodyVerdict) => this.samples.filter((s) => s.body === v).length;
    return (['NO_PERSON', 'OUT_OF_FRAME', 'UNCLEAR', 'NOT_PLANK'] as const).reduce((a, b) => (count(b) > count(a) ? b : a));
  }
}

/** 화면 제목·설명과, 멀리서도 들리게 말할 문장. */
export function cameraCheckText(status: CameraCheckStatus, kind: ExerciseKind): { title: string; detail: string; speech: string | null } {
  switch (status) {
    case 'WAITING':
      return { title: '카메라를 준비하고 있어요', detail: '폰을 세워 두고 뒤로 물러나 주세요.', speech: null };
    case 'NO_PERSON':
      return { title: '폰 앞에 서 주세요', detail: '폰을 세워 두고 물러나면 자동으로 확인해요.', speech: null };
    case 'OUT_OF_FRAME':
      return { title: '전신이 다 안 보여요', detail: '머리부터 발끝까지 보이게 물러나 주세요.', speech: '전신이 다 안 보여요. 조금 더 뒤로 물러나 주세요' };
    case 'NOT_PLANK':
      return { title: '옆모습이 보이게 엎드려 주세요', detail: '팔을 펴고 버티면 자동으로 시작해요.', speech: '옆모습이 보이게 엎드려서 팔을 펴고 버텨 주세요' };
    case 'UNCLEAR':
      if (kind === 'push_up') {
        return { title: '팔이 흐릿하게 보여요', detail: '조명을 밝게 하고, 팔을 가리는 물건을 치워 주세요.', speech: '팔이 잘 안 보여요. 밝은 곳에서 가리는 물건을 치워 주세요' };
      }
      return kind === 'lunge'
        ? { title: '두 다리가 흐릿하게 보여요', detail: '조명을 밝게 하고, 다리를 가리는 물건을 치워 주세요.', speech: '두 다리가 잘 안 보여요. 밝은 곳에서 가리는 물건을 치워 주세요' }
        : { title: '무릎·발목이 흐릿하게 보여요', detail: '조명을 밝게 하고, 다리를 가리는 물건을 치워 주세요.', speech: '무릎과 발목이 잘 안 보여요. 밝은 곳에서 가리는 물건을 치워 주세요' };
    case 'FRONT':
      if (kind === 'push_up') {
        return { title: '몸을 옆으로 돌려 주세요', detail: '머리 쪽에서 찍으면 횟수를 세기 어려워요. 옆모습이 보이게 엎드려 주세요.', speech: '몸을 돌려서 옆모습이 보이게 엎드려 주세요' };
      }
      return kind === 'lunge'
        ? { title: '옆으로 서 주세요', detail: '정면에서는 횟수를 세기 어려워요. 옆모습이 보이게 서 주세요.', speech: '정면으로 보여요. 옆모습이 보이게 돌아서 주세요' }
        : { title: '몸을 45도 돌려 주세요', detail: '정면에서는 횟수를 세기 어려워요.', speech: '정면으로 보여요. 몸을 45도 돌려 주세요' };
    case 'OK':
      return { title: '전신이 잘 보여요', detail: '그대로 계시면 운동을 시작할게요.', speech: null };
  }
}

export function cameraCheckPassSpeech(status: CameraCheckStatus, kind: ExerciseKind): string {
  if (status !== 'FRONT') return '좋아요. 운동을 시작할게요';
  return `운동을 시작할게요. 횟수가 안 올라가면 ${kind === 'squat' ? '몸을 45도 돌려' : '옆모습이 보이게 돌아서'} 주세요`;
}
