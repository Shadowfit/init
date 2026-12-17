import type { DevicePoseModel } from '@/types/pose';

/**
 * 관절 모델(.task) 목록 — 앱(model.ts)과 웹(model.web.ts)이 같이 쓴다.
 *
 * 판(버전) 1 로 고정한다 — `latest` 를 쓰면 구글이 모델을 바꿀 때 서버 판정 기준과 어긋난 좌표가 조용히 들어온다.
 * md5 는 앱이 받은 파일을 확인할 때(expo-file-system 이 md5 를 준다), sha256 은 웹이 확인할 때(브라우저 Web Crypto 에는 md5 가 없다) 쓴다.
 * 둘 다 2026-12-17 에 같은 파일에서 계산했다.
 */
export type PoseModelVariant = 'lite' | 'full';

export type PoseModelSpec = { file: string; url: string; md5: string; sha256: string; bytes: number; serverName: DevicePoseModel };

export const POSE_MODELS: Record<PoseModelVariant, PoseModelSpec> = {
  lite: {
    file: 'pose_landmarker_lite_v1.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    md5: '04a75ddf7c811ac7a1a4523266dd7d88',
    sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
    bytes: 5777746,
    serverName: 'blazepose_lite',
  },
  full: {
    file: 'pose_landmarker_full_v1.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
    md5: '83879689d373d143be094c972355e48e',
    sha256: '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1',
    bytes: 9398198,
    serverName: 'blazepose_full',
  },
};
