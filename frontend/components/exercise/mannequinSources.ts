import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import type { MannequinSources } from './mannequin/buildMannequinHtml';

/** 앱에 함께 든 파일이라 인터넷이 없어도 읽힌다. 개발 서버에서는 Metro 에서 받아 온다. */
async function localFile(module: number): Promise<File> {
  const asset = await Asset.fromModule(module).downloadAsync();
  if (!asset.localUri) throw new Error(`3D 시범 파일을 찾지 못했다: ${asset.name}`);
  return new File(asset.localUri);
}

export async function readMannequinSources(): Promise<MannequinSources> {
  const [three, body] = await Promise.all([
    localFile(require('./mannequin/three.min.txt')),
    localFile(require('./mannequin/body.glb')),
  ]);
  const [threeText, bodyBase64] = await Promise.all([three.text(), body.base64()]);
  return { three: threeText, bodyBase64 };
}
