/* 화면 문구 금지어 검사 — 기준은 docs/27-ui-copy.md:  node utils/uiCopy.test.cjs
 * 앱 소스의 문자열·JSX 글자만 본다(주석은 안 본다). 서버가 보내는 문구는 여기서 못 본다.
 * 문구를 파일(화면)별로 모두 뽑아 보려면:  node utils/uiCopy.test.cjs --list */
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');

const ROOT = path.join(__dirname, '..');
const DIRS = ['app', 'components', 'services', 'stores', 'utils', 'lib', 'constants'];
/** 약관·동의·건강 고지는 따로 확인한 뒤 바꾼다(#1495 «주의»). legalDocs 는 docs/legal 원문에서 만든 것이라 거기서 고친다. */
const EXCLUDED_FILES = new Set(['lib/healthNotice.ts', 'constants/legalDocs.ts']);
const CONSENT = /동의합니다$/;

const RULES = [
  { name: '합니다체(해요체로 쓴다)', re: /(니다|니까|십시오)(?![가-힣])/, allow: CONSENT },
  { name: '«미인정»(«횟수 제외» 로 쓴다)', re: /미인정|인정되지/ },
  { name: '«인정 횟수»(«센 횟수» 로 쓴다)', re: /인정 횟수/ },
  { name: '«확인» 버튼(하는 일을 이름으로 쓴다)', re: /^확인$/ },
  { name: '«~ 실패» 제목(«~하지 못했어요» 로 쓴다)', re: /^(?!\[).*실패( \(.*\))?$/ },
  { name: '«오류» 만 있는 제목(무슨 일인지 쓴다)', re: /^오류$/ },
  { name: '부상을 막거나 치료한다고 읽히는 말', re: /부상 ?(방지|예방)|부상을 (막|예방)|치료|재활 전문/ },
];

const violations = (text) => RULES.filter((r) => r.re.test(text) && !r.allow?.test(text)).map((r) => r.name);

function strings(source) {
  const found = [];
  const visit = (n) => {
    if (!n || typeof n.type !== 'string') return;
    let text = null;
    if (n.type === 'StringLiteral' || n.type === 'JSXText') text = n.value;
    else if (n.type === 'TemplateLiteral') text = n.quasis.map((q) => q.value.cooked).join('{}');
    if (text && /[가-힣]/.test(text)) found.push({ line: n.loc.start.line, text: text.replace(/\s+/g, ' ').trim() });
    for (const [key, value] of Object.entries(n)) {
      if (key.endsWith('Comments')) continue;
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  };
  visit(parser.parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] }).program);
  return found;
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(path.join(dir, e.name));
  return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : [];
});

let failed = 0;
const check = (ok, message) => { if (!ok) { failed++; console.log(`  ✗ ${message}`); } };

// 검사 자체가 조용히 아무것도 안 잡는 상태가 되지 않게, 어긴 문구와 지킨 문구를 먼저 넣어 본다
for (const bad of ['저장했습니다', '하시겠습니까?', '미인정 2', '인정 횟수 3회', '확인', '삭제 실패', '회원가입 실패 ({})', '오류', '부상 방지 중심', '재활 전문']) {
  check(violations(bad).length > 0, `잡아야 하는데 지나감: ${bad}`);
}
for (const good of ['저장했어요', '이용약관에 동의합니다', '확인 코드', '[auth] 상태 조회 실패', '부상 중이라면 전문가와 상담하세요']) {
  check(violations(good).length === 0, `지켰는데 잡힘: ${good}`);
}

let scanned = 0;
for (const file of DIRS.flatMap((d) => walk(path.join(ROOT, d)))) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const listing = process.argv.includes('--list');
  if (EXCLUDED_FILES.has(rel) && !listing) continue;
  for (const { line, text } of strings(fs.readFileSync(file, 'utf8'))) {
    scanned++;
    if (listing) console.log(`${rel}:${line}\t${text}`);
    for (const name of violations(text)) check(false, `${rel}:${line} ${name} — ${text.slice(0, 80)}`);
  }
}
check(scanned > 500, `문구를 ${scanned}개만 읽었다 — 경로나 파서가 바뀌었는지 본다`);

console.log(failed ? `${failed}건 어김` : `문구 ${scanned}개 통과`);
process.exit(failed ? 1 : 0);
