import { useEffect, useMemo, useState } from 'react';
import { buildMannequinHtml, type MannequinExercise, type MannequinSources } from './mannequin/buildMannequinHtml';
import { readMannequinSources } from './mannequinSources';

// 한 번 읽으면 앱이 켜져 있는 동안 다시 쓴다. 실패는 남기지 않아 화면을 다시 열면 다시 읽는다.
let cached: Promise<MannequinSources> | null = null;

function loadOnce(): Promise<MannequinSources> {
  cached ??= readMannequinSources().catch((e) => {
    cached = null;
    throw e;
  });
  return cached;
}

/** 3D 장면 HTML. 파일을 읽는 동안 html 은 null 이고, 못 읽으면 failed 가 true 다. */
export function useMannequinHtml(exercise: MannequinExercise, compare = false): { html: string | null; failed: boolean } {
  const [sources, setSources] = useState<MannequinSources | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadOnce().then(
      (s) => { if (alive) setSources(s); },
      (e) => {
        console.warn('[mannequin] 3D 자료를 읽지 못했다', e);
        if (alive) setFailed(true);
      },
    );
    return () => { alive = false; };
  }, []);

  const html = useMemo(() => (sources ? buildMannequinHtml(exercise, sources, { compare }) : null), [exercise, sources, compare]);
  return { html, failed };
}
