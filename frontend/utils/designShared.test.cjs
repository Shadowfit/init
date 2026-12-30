/* 앱과 관리자 웹이 함께 쓰는 디자인 값 검사 — 기준은 docs/30-app-admin-design.md:  node utils/designShared.test.cjs
 * 앱 색은 constants/Colors.ts, 관리자 웹 색은 admin-web/src/styles.css 에 따로 적는다. 한쪽만 바꾸면 여기서 실패한다. */
const fs = require('fs');
const path = require('path');

const app = fs.readFileSync(path.join(__dirname, '..', 'constants', 'Colors.ts'), 'utf8');
const admin = fs.readFileSync(path.join(__dirname, '..', '..', 'admin-web', 'src', 'styles.css'), 'utf8');

/** 꼭 같아야 하는 값: 이름, 앱에서 찾는 식, 관리자 웹의 변수 */
const SAME = [
  { name: '브랜드 라임', app: /\b(?:lime|primary):\s*'(#[0-9a-fA-F]{6})'/, admin: '--lime' },
];
/** 뜻만 같으면 되는 값: 값은 달라도 양쪽에 있어야 한다 */
const MEANING = [['success', '--ok'], ['warning', '--warn'], ['error', '--danger'], ['info', '--info']];

const appValue = (re) => app.match(re)?.[1]?.toLowerCase();
const adminValue = (variable) => admin.match(new RegExp(`^\\s*${variable}:\\s*([^;]+);`, 'm'))?.[1].trim().toLowerCase();

let failed = 0;
const check = (ok, message) => { if (!ok) { failed++; console.log(`  ✗ ${message}`); } };
for (const s of SAME) {
  const a = appValue(s.app), b = adminValue(s.admin);
  check(a && b, `${s.name}: 값을 못 찾았다 (앱 ${a}, 관리자 ${b})`);
  check(a === b, `${s.name}: 앱 ${a} 와 관리자 ${s.admin} ${b} 가 다르다 — 양쪽을 같이 바꾼다`);
}
for (const [key, variable] of MEANING) {
  check(appValue(new RegExp(`\\b${key}:\\s*'([^']+)'`)), `앱에 ${key} 색이 없다`);
  check(adminValue(variable), `관리자 웹에 ${variable} 색이 없다`);
}
const mode = require('../app.json').expo.userInterfaceStyle;
check(mode === 'dark', `app.json userInterfaceStyle 이 ${mode} — 화면은 어두운 색으로 고정돼 있다`);

console.log(failed ? `${failed}건 어김` : '앱·관리자 웹 함께 쓰는 값 통과');
process.exit(failed ? 1 : 0);
