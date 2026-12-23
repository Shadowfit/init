/**
 * 운동 화면 — 관절 찾기 네이티브 모듈이 없는 빌드(Expo Go 등)나 카메라·WebAssembly 가 없는 브라우저.
 *
 * 사진 경로(2026-12-20 삭제) 시절에는 이 경우 사진 방식으로 돌아갔다. 이제 돌아갈 곳이 없어 «미지원» 안내다.
 * isPoseCameraAvailable() 은 화면 모듈을 불러올 때 한 번 읽으므로 파일을 따로 둔다.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()] }));
jest.mock('@/modules/pose-camera', () => ({
  ...require('@/testing/poseCameraHarness').poseCameraModule,
  isPoseCameraAvailable: () => false,
}));
jest.mock('@/lib/devicePose/choiceStore', () => require('@/testing/poseCameraHarness').choiceStoreModule);
jest.mock('@/lib/devicePose/model', () => require('@/testing/poseCameraHarness').modelModule);
jest.mock('expo-haptics', () => ({ notificationAsync: jest.fn(() => Promise.resolve()), NotificationFeedbackType: { Error: 'error' } }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('@/lib/beepPlayer', () => ({ initBeeps: jest.fn(() => Promise.resolve()), playBeep: jest.fn(), releaseBeeps: jest.fn() }));
jest.mock('@/components/exercise/MannequinDemo', () => () => null);
jest.mock('@/lib/motion/recorder', () => ({ motionRecorder: { start: jest.fn(), push: jest.fn(), stop: jest.fn() } }));
jest.mock('@/services/aiService', () => ({ aiConfigError: null, aiService: { detectPoseFrames: jest.fn() } }));
jest.mock('@/services/exercisesService', () => ({
  exercisesService: {
    startSession: jest.fn(),
    endSession: jest.fn(() => Promise.resolve({})),
    getActiveSession: jest.fn(() => Promise.resolve({ status: 204, data: null })),
    reattachSession: jest.fn(),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import ExerciseScreen from '@/app/(tabs)/exercise';

it('카메라·운동 시작 버튼 대신 «미지원» 안내를 띄운다', async () => {
  await render(<ExerciseScreen />);

  await waitFor(() => expect(screen.getByText('이 기기에서는 운동 분석을 지원하지 않아요')).toBeTruthy());
  expect(screen.queryByLabelText('운동 시작')).toBeNull();
  expect(screen.queryByTestId('pose-camera')).toBeNull();
});
