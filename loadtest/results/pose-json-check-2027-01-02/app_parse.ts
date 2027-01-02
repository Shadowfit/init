type Pt = { x: number; y: number; v: number };
function parse(json: string | null | undefined): Pt[] | null {
  if (!json) return null;
  try {
    const arr = JSON.parse(json);
    if (!Array.isArray(arr) || arr.length < 33) return null;
    const pts = arr.map((p: unknown): Pt | null => {
      // 실제 저장 형식(로컬 DB 실측): {x, y, z, index, visibility}. 튜플 [x,y,z,v] 도 받는다.
      if (p && typeof p === 'object' && !Array.isArray(p)) {
        const o = p as { x?: unknown; y?: unknown; visibility?: unknown };
        if (typeof o.x === 'number' && typeof o.y === 'number') {
          return { x: o.x, y: o.y, v: typeof o.visibility === 'number' ? o.visibility : 1 };
        }
        return null;
      }
      if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number') {
        return { x: p[0], y: p[1], v: typeof p[3] === 'number' ? p[3] : 1 };
      }
      return null;
    });
    return pts.every(Boolean) ? (pts as Pt[]) : null;
  } catch {
    return null;
  }
}
import { readFileSync } from 'node:fs';
const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l: string) => JSON.parse(l));
const ok = parse(rows.find((r: any) => r.name === '정상').json)!;
for (const r of rows) { const p = parse(r.json); const same = p && [0, 11, 23, 25, 27].every((i) => p[i].x === ok[i].x && p[i].y === ok[i].y);
  console.log('APP', r.name, '|', !p ? '그림 없음' : same ? '맞게 그림' : '★ 다른 관절 자리에 그림'); }
