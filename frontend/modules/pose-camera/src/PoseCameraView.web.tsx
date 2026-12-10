import type { PoseCameraViewProps } from './PoseCamera.types';

// 웹은 폰 관절 찾기를 쓰지 않는다(사진 경로 그대로).
export function isPoseCameraAvailable(): boolean {
  return false;
}

export default function PoseCameraView(_props: PoseCameraViewProps) {
  return null;
}
