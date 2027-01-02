import type { ViewProps } from 'react-native';

/** 관절 하나 — [x, y, z, visibility]. x·y 는 위가 위인 원본 이미지 기준 0~1(전면 카메라도 반전 안 함). */
export type DeviceLandmark = [number, number, number, number];

/** 프레임 하나에서 찾은 사람들(최대 maxPoses). 사람이 없으면 poses 가 빈 배열이다. */
export type PoseFrameEvent = {
  /** 촬영 시각(단조 시계, ms). 기준점은 기기마다 다르다 — 서버가 세션 첫 프레임을 0 으로 옮긴다. */
  tMs: number;
  /** 좌표를 정규화한 프레임의 너비/높이(회전 반영 후). */
  aspect: number;
  poses: DeviceLandmark[][];
  /** 이 프레임의 관절 찾기에 걸린 시간(ms). 느린 기기 판단용. */
  inferMs: number;
};

/** fallbackReason 은 앱(네이티브)에서 CPU 일 때만 온다 — GPU 를 두고 CPU 로 간 까닭(#1501). */
export type PoseReadyEvent = { delegate: 'GPU' | 'CPU'; fallbackReason?: string };
/** RUNTIME_DOWNLOAD_FAILED 는 웹에서만 난다 — 관절 찾기 프로그램(WASM)을 못 받았다. 기기 문제(MODEL_LOAD_FAILED)와 달리 다시 받으면 된다. */
export type PoseErrorEvent = {
  code: 'MODEL_LOAD_FAILED' | 'RUNTIME_DOWNLOAD_FAILED' | 'CAMERA_FAILED' | 'INFERENCE_FAILED';
  message: string;
};

export type PoseCameraViewProps = ViewProps & {
  /** false 면 카메라를 멈춘다(모델은 그대로 둔다). */
  active: boolean;
  facing?: 'front' | 'back';
  /** 내려받아 둔 .task 모델 파일 경로(file:// 있어도 된다). 없으면 미리보기만 나온다. */
  modelPath?: string | null;
  targetFps?: number;
  /** 한 프레임에서 찾을 최대 인원. 2 면 뒤 사람이 섞여도 JS 가 한 명을 고를 수 있다. */
  maxPoses?: number;
  onPose?: (e: { nativeEvent: PoseFrameEvent }) => void;
  onReady?: (e: { nativeEvent: PoseReadyEvent }) => void;
  onPoseError?: (e: { nativeEvent: PoseErrorEvent }) => void;
};
