/**
 * 운동 화면 테스트용 가짜 PoseCameraView — 네이티브 카메라 대신 테스트가 프레임·오류를 직접 흘려 넣는다.
 *
 * 사진 경로(2026-12-20 삭제) 시절 테스트는 CameraView.takePictureAsync 를 흉내 냈다. 지금 프레임은 폰이 관절을 찾아
 * onPose 로 올리므로, 화면이 넘긴 콜백을 잡아 두었다가 emitFrame·emitError 로 부른다.
 *
 * 쓰는 법(jest.mock 팩토리는 바깥 변수를 못 쓰니 require 로 가져온다):
 *   jest.mock('@/modules/pose-camera', () => require('@/testing/poseCameraHarness').poseCameraModule);
 *   jest.mock('@/lib/devicePose/choiceStore', () => require('@/testing/poseCameraHarness').choiceStoreModule);
 *   jest.mock('@/lib/devicePose/model', () => require('@/testing/poseCameraHarness').modelModule);
 */
import React from 'react';
import { View } from 'react-native';
import type { CameraStateEvent, PoseCameraViewProps, PoseErrorEvent } from '@/modules/pose-camera/src/PoseCamera.types';

let latest: PoseCameraViewProps | null = null;
let clock = 1000;

function PoseCameraViewMock(props: PoseCameraViewProps) {
  // 렌더 중에 바깥 변수를 바꾸면 oxlint(react/globals)가 막는다 — 커밋 뒤(effect)에 잡아 둔다. 테스트의 render·act 가 effect 까지 돌린다.
  React.useEffect(() => {
    latest = props;
  });
  return <View testID="pose-camera">{null}</View>;
}

export const poseCameraModule = {
  __esModule: true,
  default: PoseCameraViewMock,
  PoseCameraView: PoseCameraViewMock,
  isPoseCameraAvailable: () => true,
};

/** 저장해 둔 기기 선택이 full 로 굳어 있다 — 화면이 미리보기 측정 없이 바로 카메라를 띄운다. */
export const choiceStoreModule = {
  loadChoice: () => Promise.resolve({ v: 1, choice: 'full', fps: 15, appVersion: 'test', decidedAt: 0 }),
  saveChoice: () => {},
  appVersion: () => 'test',
};

export const modelModule = {
  POSE_MODELS: {
    full: { serverName: 'blazepose_full' },
    lite: { serverName: 'blazepose_lite' },
  },
  ensurePoseModel: () => Promise.resolve('file:///model.task'),
};

/** 화면이 카메라에 넘긴 최신 props. */
export function cameraProps(): PoseCameraViewProps {
  if (!latest) throw new Error('PoseCameraView 가 아직 그려지지 않았다');
  return latest;
}

/** 프레임 하나(사람 없음 — 좌표는 비어도 묶음은 나간다). 촬영 시각은 67ms(≈15fps)씩 늘린다. */
export function emitFrame() {
  clock += 67;
  cameraProps().onPose?.({ nativeEvent: { tMs: clock, aspect: 0.75, poses: [], inferMs: 20 } });
}

export function emitError(code: PoseErrorEvent['code'], message = 'test') {
  cameraProps().onPoseError?.({ nativeEvent: { code, message } });
}

export function emitCameraState(state: CameraStateEvent['state'], reason?: CameraStateEvent['reason']) {
  cameraProps().onCameraState?.({ nativeEvent: { state, reason } });
}

export function resetHarness() {
  latest = null;
  clock = 1000;
}

/** /pose/frames 성공 응답 — 필요한 필드만 덮어쓴다. */
export function framesOk(over: Record<string, unknown> = {}) {
  return { data: { success: true, accepted: 1, skipped: [], events: [], rep_count: 0, ...over } };
}

/** /pose/frames «세션 없음» 응답. */
export const framesLost = {
  data: { success: false, skip_reason: 'SESSION_NOT_FOUND', accepted: 0, skipped: [], events: [], rep_count: null },
};
