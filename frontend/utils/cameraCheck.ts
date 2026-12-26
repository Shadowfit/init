import type { DeviceLandmark } from '@/modules/pose-camera';

/**
 * 운동 시작 전 카메라 위치 확인 — 기기가 찾은 좌표만으로 «전신이 보이는가», «정면은 아닌가» 를 본다. 서버에 보내지 않는다.
 *
 * 전신: 서버가 횟수를 셀 때 요구하는 관절·신뢰도와 같다(스쿼트는 한쪽 다리, 런지는 양쪽 다리와 발).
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

export type CameraCheckStatus = 'WAITING' | 'NO_PERSON' | 'OUT_OF_FRAME' | 'UNCLEAR' | 'FRONT' | 'OK';
type BodyVerdict = Exclude<CameraCheckStatus, 'WAITING' | 'FRONT'>;

const NOSE = 0;
const SQUAT_CHAINS = [[11, 23, 25, 27], [12, 24, 26, 28]];
const LUNGE_JOINTS = [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];

const inFrame = (p: DeviceLandmark) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;

export function judgeBody(pose: DeviceLandmark[] | null, isLunge: boolean): BodyVerdict {
  if (!pose || pose.length < 33) return 'NO_PERSON';
  const chains = isLunge ? [LUNGE_JOINTS] : SQUAT_CHAINS;
  const minVisibility = isLunge ? 0.6 : 0.55;
  const framed = inFrame(pose[NOSE]) ? chains.filter((chain) => chain.every((i) => inFrame(pose[i]))) : [];
  if (framed.length === 0) return 'OUT_OF_FRAME';
  return framed.some((chain) => chain.every((i) => pose[i][3] >= minVisibility)) ? 'OK' : 'UNCLEAR';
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

  constructor(private readonly isLunge: boolean) {}

  push(t: number, pose: DeviceLandmark[] | null, aspect: number): CameraCheckResult {
    const last = this.samples[this.samples.length - 1];
    if (last && (t < last.t || t - last.t > MAX_GAP_MS)) this.reset();
    const body = judgeBody(pose, this.isLunge);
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
    return (['NO_PERSON', 'OUT_OF_FRAME', 'UNCLEAR'] as const).reduce((a, b) => (count(b) > count(a) ? b : a));
  }
}

/** 화면 제목·설명과, 멀리서도 들리게 말할 문장. */
export function cameraCheckText(status: CameraCheckStatus, isLunge: boolean): { title: string; detail: string; speech: string | null } {
  switch (status) {
    case 'WAITING':
      return { title: '카메라를 준비하고 있어요', detail: '폰을 세워 두고 뒤로 물러나 주세요.', speech: null };
    case 'NO_PERSON':
      return { title: '폰 앞에 서 주세요', detail: '폰을 세워 두고 물러나면 자동으로 확인해요.', speech: null };
    case 'OUT_OF_FRAME':
      return { title: '전신이 다 안 보여요', detail: '머리부터 발끝까지 보이게 물러나 주세요.', speech: '전신이 다 안 보여요. 조금 더 뒤로 물러나 주세요' };
    case 'UNCLEAR':
      return isLunge
        ? { title: '두 다리가 흐릿하게 보여요', detail: '조명을 밝게 하고, 다리를 가리는 물건을 치워 주세요.', speech: '두 다리가 잘 안 보여요. 밝은 곳에서 가리는 물건을 치워 주세요' }
        : { title: '무릎·발목이 흐릿하게 보여요', detail: '조명을 밝게 하고, 다리를 가리는 물건을 치워 주세요.', speech: '무릎과 발목이 잘 안 보여요. 밝은 곳에서 가리는 물건을 치워 주세요' };
    case 'FRONT':
      return isLunge
        ? { title: '옆으로 서 주세요', detail: '정면에서는 횟수를 세기 어려워요. 옆모습이 보이게 서 주세요.', speech: '정면으로 보여요. 옆모습이 보이게 돌아서 주세요' }
        : { title: '몸을 45도 돌려 주세요', detail: '정면에서는 횟수를 세기 어려워요.', speech: '정면으로 보여요. 몸을 45도 돌려 주세요' };
    case 'OK':
      return { title: '전신이 잘 보여요', detail: '그대로 계시면 운동을 시작할게요.', speech: null };
  }
}

export function cameraCheckPassSpeech(status: CameraCheckStatus, isLunge: boolean): string {
  if (status !== 'FRONT') return '좋아요. 운동을 시작할게요';
  return `운동을 시작할게요. 횟수가 안 올라가면 ${isLunge ? '옆모습이 보이게 돌아서' : '몸을 45도 돌려'} 주세요`;
}
