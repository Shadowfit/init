import { Directory, File, Paths } from 'expo-file-system';
import type { DevicePoseModel } from '@/types/pose';

/**
 * 폰에서 쓸 관절 모델(.task) 내려받기.
 *
 * 앱에 넣지 않고 처음 쓸 때 받는다 — full 은 9.4MB, lite 는 5.8MB 라 저장소·앱 크기를 아낀다. 받은 파일은 문서 폴더에 남아 다음부터는
 * 바로 쓴다. MD5 가 맞지 않으면(받다 끊김·바뀐 파일) 버리고 다시 받는다.
 *
 * 판(버전) 1 로 고정한다 — `latest` 를 쓰면 구글이 모델을 바꿀 때 서버 판정 기준과 어긋난 좌표가 조용히 들어온다.
 */
export type PoseModelVariant = 'lite' | 'full';

type Spec = { file: string; url: string; md5: string; serverName: DevicePoseModel };

export const POSE_MODELS: Record<PoseModelVariant, Spec> = {
  lite: {
    file: 'pose_landmarker_lite_v1.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    md5: '04a75ddf7c811ac7a1a4523266dd7d88',
    serverName: 'blazepose_lite',
  },
  full: {
    file: 'pose_landmarker_full_v1.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
    md5: '83879689d373d143be094c972355e48e',
    serverName: 'blazepose_full',
  },
};

const pending = new Map<PoseModelVariant, Promise<string>>();

/** 모델 파일의 로컬 경로(file://...). 같은 모델을 동시에 두 번 받지 않는다. */
export function ensurePoseModel(variant: PoseModelVariant): Promise<string> {
  const running = pending.get(variant);
  if (running) return running;
  const task = download(variant).finally(() => pending.delete(variant));
  pending.set(variant, task);
  return task;
}

async function download(variant: PoseModelVariant): Promise<string> {
  const spec = POSE_MODELS[variant];
  const dir = new Directory(Paths.document, 'pose-models');
  dir.create({ idempotent: true, intermediates: true });
  const target = new File(dir, spec.file);
  if (target.exists) {
    if (target.md5 === spec.md5) return target.uri;
    target.delete();
  }
  const part = new File(Paths.cache, `${spec.file}.part`);
  if (part.exists) part.delete();
  const got = await File.downloadFileAsync(spec.url, part);
  if (got.md5 !== spec.md5) {
    got.delete();
    throw new Error(`관절 모델 파일이 맞지 않아요(${variant})`);
  }
  await got.move(target);
  return target.uri;
}
