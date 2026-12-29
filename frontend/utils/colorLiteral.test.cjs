/* 화면에서 색 값을 바로 쓰는지 검사 — 기준은 docs/29-app-colors.md:  node utils/colorLiteral.test.cjs
 * 색은 constants/Colors.ts 의 COLORS 를 쓴다. 지금 남은 곳은 아래 목록에 파일별 개수로 둔다. 줄이면 숫자도 낮춘다. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIRS = ['app', 'components', 'lib', 'utils', 'services', 'stores', 'constants'];
const REMAINING = {
  'app/+not-found.tsx': 1,
  'app/compare/[id].tsx': 1,
  'components/compare/TimelineBar.tsx': 5,
  'components/exercise/CameraCheckOverlay.tsx': 2,
  'components/exercise/ReadinessBanner.tsx': 5,
  'components/exercise/screen/styles.ts': 9,
  'components/exercise/WorkoutHud.tsx': 3,
  'components/group/screen/groupText.ts': 1,
  'components/social/ShareSessionSheet.tsx': 1,
};
const COLOR = /(['"`])(#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\1|rgba?\([^'"`]*\1)/g;

const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).flatMap((e) => {
  if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(path.join(dir, e.name));
  return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : [];
});
const count = (source) => source.split('\n')
  .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
  .reduce((n, l) => n + (l.match(COLOR)?.length ?? 0), 0);

const actual = {};
let files = 0;
for (const file of DIRS.flatMap((d) => walk(path.join(ROOT, d)))) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (rel === 'constants/Colors.ts') continue;
  files++;
  const n = count(fs.readFileSync(file, 'utf8'));
  if (n) actual[rel] = n;
}

if (process.argv.includes('--list')) {
  console.log(JSON.stringify(actual, null, 2));
  process.exit(0);
}

let failed = 0;
const check = (ok, message) => { if (!ok) { failed++; console.log(`  ✗ ${message}`); } };
check(count("a: '#fff', b: 'rgba(0, 0, 0, 0.5)', c: `#CAFF00`") === 3, '검사가 색 값을 못 잡는다');
check(count("// '#fff'\nconst id = '#12'; const s = '#section'") === 0, '검사가 색이 아닌 것을 잡는다');
check(files > 60, `파일을 ${files}개만 읽었다`);
for (const rel of new Set([...Object.keys(actual), ...Object.keys(REMAINING)])) {
  const now = actual[rel] ?? 0, allowed = REMAINING[rel] ?? 0;
  check(now <= allowed, `${rel}: 색 값을 바로 쓴 곳 ${now}개(목록 ${allowed}개) — constants/Colors.ts 의 COLORS 를 쓴다`);
  check(now >= allowed, `${rel}: ${now}개로 줄었다 — 목록의 ${allowed} 를 낮춘다`);
}
console.log(failed ? `${failed}건 어김` : `색 값 검사 통과 (남은 곳 ${Object.values(actual).reduce((a, b) => a + b, 0)}개)`);
process.exit(failed ? 1 : 0);
