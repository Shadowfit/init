import { isDownloadFailure, nextTimestamp, shouldProcess, toPoseFrameEvent } from '@/modules/pose-camera/src/webFrame';
import { sha256Hex } from '../model.web';
import { POSE_MODELS } from '../modelSpec';
import { toDeviceFrame } from '../events';

/** 웹 관절 찾기(PoseCameraView.web)의 순수 계산 — 네이티브와 같은 이벤트를 내는지. */
describe('toPoseFrameEvent — tasks-vision 결과를 네이티브 이벤트 모양으로', () => {
  const lm = (x: number, y: number, visibility?: number) => ({ x, y, z: -0.1, visibility });

  it('좌표를 반전하지 않고 [x, y, z, visibility] 로, 가로세로 비율은 너비/높이', () => {
    const ev = toPoseFrameEvent([[lm(0.2, 0.3, 0.9), lm(0.8, 0.7, 0.4)]], 1234, 640, 480, 7.5);
    expect(ev).toEqual({
      tMs: 1234,
      aspect: 640 / 480,
      poses: [[[0.2, 0.3, -0.1, 0.9], [0.8, 0.7, -0.1, 0.4]]],
      inferMs: 7.5,
    });
  });

  it('visibility 가 없으면 0, 사람이 없으면 poses 가 빈 배열', () => {
    expect(toPoseFrameEvent([[lm(0.5, 0.5)]], 1, 4, 3, 0).poses[0][0][3]).toBe(0);
    expect(toPoseFrameEvent([], 1, 4, 3, 0).poses).toEqual([]);
  });

  it('앱과 같은 변환(toDeviceFrame)을 그대로 지난다', () => {
    const pose = Array.from({ length: 33 }, (_, i) => lm(i / 40, 0.5, 0.9));
    const ev = toPoseFrameEvent([pose], 500, 640, 480, 3);
    const frame = toDeviceFrame(ev.tMs, ev.poses[0]);
    expect(frame.t_ms).toBe(500);
    expect(frame.lm).toHaveLength(33);
  });
});

describe('nextTimestamp — detectForVideo 는 같거나 작은 시각을 거절한다', () => {
  it('시계가 앞으로 가면 반올림한 그 값', () => {
    expect(nextTimestamp(100, 150.4)).toBe(150);
  });
  it('시계가 멈추거나 되돌아가도 1ms 씩 늘린다', () => {
    expect(nextTimestamp(150, 150.2)).toBe(151);
    expect(nextTimestamp(151, 120)).toBe(152);
  });
});

describe('shouldProcess — 목표 초당 장수', () => {
  it('첫 프레임은 늘 처리', () => {
    expect(shouldProcess(0, null, 15)).toBe(true);
  });
  it('15fps 면 60Hz 화면에서 4칸(66.7ms)마다 — 반 프레임 여유로 5칸으로 밀리지 않는다', () => {
    expect(shouldProcess(50, 0, 15)).toBe(false);
    expect(shouldProcess(66.7, 0, 15)).toBe(true);
    expect(shouldProcess(60, 0, 15)).toBe(true);
  });
  it('목표는 1~30 으로 묶는다(네이티브와 같다)', () => {
    expect(shouldProcess(20, 0, 120)).toBe(false);
    expect(shouldProcess(30, 0, 120)).toBe(true);
  });
});

describe('isDownloadFailure — 못 받은 것과 못 돌리는 것을 가른다', () => {
  const up = () => Promise.resolve(true);
  it('script 태그 실패(이벤트 객체)·받기 실패 문구는 받기 실패', async () => {
    expect(await isDownloadFailure({ type: 'error' }, up)).toBe(true);
    for (const m of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) {
      expect(await isDownloadFailure(new Error(m), up)).toBe(true);
    }
  });
  it('문구로 모르면 파일에 닿는지 물어본다', async () => {
    const graph = new Error('Unable to initialize the graph');
    expect(await isDownloadFailure(graph, up)).toBe(false);
    expect(await isDownloadFailure(graph, () => Promise.resolve(false))).toBe(true);
    expect(await isDownloadFailure(graph, () => Promise.reject(new TypeError('x')))).toBe(true);
  });
});

describe('웹 모델 확인값', () => {
  it('두 모델 모두 sha256 이 64자리 16진수', () => {
    for (const spec of Object.values(POSE_MODELS)) expect(spec.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('sha256Hex 는 표준 SHA-256 을 낸다', async () => {
    const abc = new TextEncoder().encode('abc').buffer as ArrayBuffer;
    expect(await sha256Hex(abc)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
