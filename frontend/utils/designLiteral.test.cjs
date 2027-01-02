/* 공용 부품과 디자인 값을 두고 화면이 따로 만드는지 검사(#1500, #1554):  node utils/designLiteral.test.cjs
 *   - 카드 모양(카드 바탕 + 카드 테두리 + RADIUS.md·lg)을 직접 적은 스타일 → components/ui/Card
 *   - react-native 의 Modal 을 바로 쓰는 곳 → components/ui/Dialog
 *   - 오른쪽 «>»(ChevronRight)를 직접 그린 줄 → components/ui/ListRow
 *   - 숫자로 적은 fontSize → constants/Colors.ts 의 FONT_SIZE
 * 지금 남은 곳은 아래 목록에 둔다. 줄이면 목록도 줄인다. 기준은 docs/34-ui-components.md. --list 로 지금 값을 본다. */
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');

const ROOT = path.join(__dirname, '..');
// 카드가 아니다 — 입력 칸, 고르는 줄·칩, 달력 틀, 공용 부품 자신
const CARD_SHAPES = {
  'app/(tabs)/mypage.tsx': ['logoutBtn'],
  'app/inquiry.tsx': ['input'],
  'components/group/screen/styles.ts': ['calendarContainer'],
  'components/home/DailyLogModal.tsx': ['moodBtn', 'input'],
  'components/report/VerdictReport.tsx': ['chip', 'reason'],
  'components/social/CheerModal.tsx': ['input'],
  'components/social/ModerationSheet.tsx': ['reason', 'input'],
  'components/social/ShareSessionSheet.tsx': ['groupRow', 'input'],
  'components/ui/Card.tsx': ['card'],
  'components/ui/EmptyState.tsx': ['card'],
};
// UpdateRequired: 닫을 수 없는 전체 화면이라 ✕ 가 있는 Dialog 를 쓸 수 없다
const MODALS = { 'components/ui/Dialog.tsx': 1, 'components/UpdateRequired.tsx': 1 };
// 목록 한 줄이 아니다 — 글자 링크(친구 전체 보기·이 판정이 틀렸어요·응원 문구 더 보기), 지금 값을 보이는 정보 카드, 공용 부품 자신
const CHEVRONS = {
  'app/(tabs)/mypage.tsx': 1,
  'components/home/screen/sections.tsx': 1,
  'components/report/VerdictReport.tsx': 1,
  'components/social/CheerModal.tsx': 1,
  'components/ui/ListRow.tsx': 1,
};
// 그림 글자(이모지), 2m 밖에서 보는 운동 중 글자, 한 화면에만 있는 큰 숫자, 달력·그래프의 아주 작은 번호
const FONT_SIZES = {
  'app/(onboarding)/index.tsx': 1,
  'app/(tabs)/mypage.tsx': 1,
  'app/+not-found.tsx': 1,
  'app/compare/[id].tsx': 1,
  'components/exercise/ReadinessBanner.tsx': 1,
  'components/exercise/WorkoutHud.tsx': 5,
  'components/home/DailyLogModal.tsx': 1,
  'components/home/screen/styles.ts': 1,
  'components/report/screen/styles.ts': 1,
  'components/routine/RoutineOverlays.tsx': 1,
};

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.isDirectory()) return e.name === '__tests__' || e.name === 'mannequin' ? [] : walk(path.join(dir, e.name));
  return /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [];
});

function inspect(source) {
  const found = { cards: [], modals: 0, chevrons: 0, fonts: 0 };
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'ObjectProperty') {
      if (node.key.name === 'fontSize' && node.value.type === 'NumericLiteral') found.fonts++;
      if (node.value.type === 'ObjectExpression') {
        const own = {};
        for (const p of node.value.properties) if (p.key) own[p.key.name] = source.slice(p.value.start, p.value.end);
        if (own.backgroundColor === 'COLORS.card' && own.borderColor === 'COLORS.cardBorder' && /^RADIUS\.(md|lg)$/.test(own.borderRadius ?? '')) {
          found.cards.push(node.key.name);
        }
      }
    }
    if (node.type === 'JSXOpeningElement' && node.name.name === 'Modal') found.modals++;
    if (node.type === 'JSXOpeningElement' && node.name.name === 'ChevronRight') found.chevrons++;
    for (const [key, value] of Object.entries(node)) {
      if (key.endsWith('Comments')) continue;
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  };
  visit(parser.parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] }).program);
  return found;
}

const cards = {}, modals = {}, chevrons = {}, fonts = {};
let files = 0;
for (const file of ['app', 'components'].flatMap((d) => walk(path.join(ROOT, d)))) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  files++;
  const f = inspect(fs.readFileSync(file, 'utf8'));
  if (f.cards.length) cards[rel] = f.cards;
  if (f.modals) modals[rel] = f.modals;
  if (f.chevrons) chevrons[rel] = f.chevrons;
  if (f.fonts) fonts[rel] = f.fonts;
}
if (process.argv.includes('--list')) {
  console.log(JSON.stringify({ cards, modals, chevrons, fonts }, null, 2));
  process.exit(0);
}

let failed = 0;
const check = (ok, message) => { if (!ok) { failed++; console.log(`  ✗ ${message}`); } };
const probe = inspect("const s = { a: { backgroundColor: COLORS.card, borderColor: COLORS.cardBorder, borderRadius: RADIUS.md }, b: { fontSize: 14 } }; const m = <Modal visible><ChevronRight /></Modal>;");
check(probe.cards.join() === 'a' && probe.fonts === 1 && probe.modals === 1 && probe.chevrons === 1, '검사가 카드 모양·글자 크기·창·줄을 못 잡는다');
check(files > 60, `파일을 ${files}개만 읽었다`);

const same = (what, actual, allowed, hint) => {
  for (const rel of new Set([...Object.keys(actual), ...Object.keys(allowed)])) {
    const now = JSON.stringify(actual[rel] ?? 0), want = JSON.stringify(allowed[rel] ?? 0);
    check(now === want, `${rel}: ${what} ${now}(목록 ${want}) — 늘었으면 ${hint}, 줄었으면 목록을 고친다`);
  }
};
same('직접 적은 카드 모양', cards, CARD_SHAPES, 'components/ui/Card 를 쓰고');
same('직접 띄운 창', modals, MODALS, 'components/ui/Dialog 를 쓰고');
same('직접 그린 목록 줄의 «>»', chevrons, CHEVRONS, 'components/ui/ListRow 를 쓰고');
same('숫자로 적은 글자 크기', fonts, FONT_SIZES, 'FONT_SIZE 를 쓰고');
console.log(failed ? `${failed}건 어김` : '디자인 값 검사 통과');
process.exit(failed ? 1 : 0);
