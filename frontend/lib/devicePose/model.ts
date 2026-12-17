import { Directory, File, Paths } from 'expo-file-system';
import { POSE_MODELS, type PoseModelVariant } from './modelSpec';

/**
 * 폰에서 쓸 관절 모델(.task) 내려받기. 웹은 model.web.ts.
 *
 * 앱에 넣지 않고 처음 쓸 때 받는다 — full 은 9.4MB, lite 는 5.8MB 라 저장소·앱 크기를 아낀다. 받은 파일은 문서 폴더에 남아 다음부터는
 * 바로 쓴다. MD5 가 맞지 않으면(받다 끊김·바뀐 파일) 버리고 다시 받는다. 모델 목록·판 고정 이유는 modelSpec.ts.
 */
export { POSE_MODELS, type PoseModelVariant } from './modelSpec';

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
