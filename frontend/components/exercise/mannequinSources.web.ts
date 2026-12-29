import { Asset } from 'expo-asset';
import type { MannequinSources } from './mannequin/buildMannequinHtml';

async function get(module: number): Promise<Response> {
  const res = await fetch(Asset.fromModule(module).uri);
  if (!res.ok) throw new Error(`3D 시범 파일을 받지 못했다: ${res.status}`);
  return res;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function readMannequinSources(): Promise<MannequinSources> {
  const [three, body] = await Promise.all([
    get(require('./mannequin/three.min.txt')).then((r) => r.text()),
    get(require('./mannequin/body.glb')).then((r) => r.blob()).then(toBase64),
  ]);
  return { three, bodyBase64: body };
}
