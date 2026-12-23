import * as React from 'react';
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { PoseCameraViewProps } from './PoseCamera.types';

// 네이티브 모듈이 없는 빌드(Expo Go·이 모듈을 넣기 전 개발 빌드)에서는 requireNativeView 가 던진다 —
// 먼저 모듈이 있는지 보고, 없으면 뷰를 만들지 않는다. 앱은 isPoseCameraAvailable() 가 false 면 «이 기기는 지원하지 않아요» 를 띄운다(사진 경로는 2026-12-20 삭제).
const nativeModule = requireOptionalNativeModule('PoseCamera');
const NativeView: React.ComponentType<PoseCameraViewProps> | null = nativeModule
  ? requireNativeView('PoseCamera')
  : null;

export function isPoseCameraAvailable(): boolean {
  return NativeView != null;
}

export default function PoseCameraView({ facing = 'front', targetFps = 15, maxPoses = 2, ...rest }: PoseCameraViewProps) {
  if (!NativeView) return null;
  return <NativeView facing={facing} targetFps={targetFps} maxPoses={maxPoses} {...rest} />;
}
