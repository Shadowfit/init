/* 알림창(Alert.alert)을 어디서 몇 번 쓰는지 검사(#1494):  node utils/alertUsage.test.cjs
 * 알림창은 «지금 답해야 하는 것» 에만 쓴다 — 되돌릴 수 없는 일의 확인, 다음으로 못 가는 막힘, 누른 일의 실패.
 * 잘됐다는 말이나 운동 중 안내는 화면 안에 보인다. 새로 쓰려면 이유를 아래에 적는다. 줄이면 숫자도 낮춘다. */
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');

const ROOT = path.join(__dirname, '..');
const ALLOWED = {
  'app/(auth)/login.tsx': [2, '로그인·회원가입 실패'],
  'app/(auth)/social-link.tsx': [1, '계정 연결 실패'],
  'app/(auth)/social-signup.tsx': [1, '구글·카카오 가입 실패'],
  'components/auth/SocialLoginButtons.tsx': [2, '구글·카카오 로그인 실패, 다른 수단으로 가입한 이메일'],
  'app/(auth)/reset-password.tsx': [3, '코드·비밀번호 실패, 바꾼 뒤 로그인 화면으로 넘어감'],
  'app/(onboarding)/index.tsx': [3, '로그인 정보 없음, 고르지 않은 항목, 저장 실패'],
  'app/(tabs)/activity.tsx': [1, '점수를 재지 않은 운동을 눌렀을 때의 설명'],
  'app/(tabs)/groups.tsx': [2, '초대 거절 확인(되돌릴 수 없음), 초대 수락·거절 실패'],
  'app/(tabs)/mypage.tsx': [6, '로그아웃·탈퇴·건강정보 동의 거두기 확인, 탈퇴·동의 거두기 실패, 소리 설정 실패'],
  'app/blocked.tsx': [1, '차단 해제 실패'],
  'app/consent.tsx': [1, '동의 저장 실패'],
  'app/group/[id].tsx': [6, '접근 불가, 코드 재발급·나가기 확인과 실패'],
  'app/inquiry.tsx': [2, '문의 접수와 실패'],
  'app/report/[id].tsx': [6, '기록 삭제 확인과 실패, PDF 저장 결과'],
  'components/exercise/screen/useWorkoutSession.ts': [3, '이어 할 수 없는 운동, AI 서버 설정 오류, 운동 종료 확인'],
  'components/group/screen/useGroupFeed.ts': [4, '응원 지우기 확인, 응원·리액션 실패'],
  'components/home/screen/GoalCard.tsx': [2, '목표 저장·삭제 실패'],
  'components/social/CommunityConsentGate.tsx': [1, '동의 저장 실패'],
  'components/social/FriendStatusList.tsx': [1, '재촉 실패'],
  'components/social/ShareSessionSheet.tsx': [3, '모임 고르기, 일부 실패, 공유 완료(시트가 닫혀 알릴 자리가 없음)'],
  'lib/healthNotice.ts': [2, '처음 한 번의 건강 안내 확인, 마이페이지에서 다시 보기'],
  'services/api.ts': [1, '정지된 계정 안내'],
  'utils/legalLinks.ts': [1, '약관 페이지를 열지 못함'],
  'utils/support.ts': [2, '메일 앱을 열지 못함'],
};

const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).flatMap((e) => {
  if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : walk(path.join(dir, e.name));
  return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : [];
});
function inspect(source) {
  let calls = 0, direct = false;
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'CallExpression' && node.callee.object?.name === 'Alert' && node.callee.property?.name === 'alert') calls++;
    if (node.type === 'ImportDeclaration' && node.source.value === 'react-native'
      && node.specifiers.some((s) => s.imported?.name === 'Alert')) direct = true;
    for (const [key, value] of Object.entries(node)) {
      if (key.endsWith('Comments')) continue;
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  };
  visit(parser.parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] }).program);
  return { calls, direct };
}

let failed = 0;
const check = (ok, message) => { if (!ok) { failed++; console.log(`  ✗ ${message}`); } };
const probe = inspect("import { Alert } from 'react-native'; Alert.alert('a'); // Alert.alert('b')\nconst s = \"Alert.alert('c')\";");
check(probe.calls === 1 && probe.direct, '검사가 알림창을 못 세거나 주석·글자를 센다');

const actual = {};
let files = 0;
for (const file of ['app', 'components', 'lib', 'utils', 'services', 'stores'].flatMap((d) => walk(path.join(ROOT, d)))) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  files++;
  const { calls, direct } = inspect(fs.readFileSync(file, 'utf8'));
  // 웹에서 react-native 의 Alert 는 아무 일도 하지 않는다 — utils/alert 가 브라우저 창으로 바꿔 준다
  check(!direct || rel.startsWith('utils/alert'), `${rel}: Alert 를 react-native 에서 바로 가져온다 — '@/utils/alert' 를 쓴다`);
  if (calls && !rel.startsWith('utils/alert')) actual[rel] = calls;
}
check(files > 60, `파일을 ${files}개만 읽었다`);
for (const rel of new Set([...Object.keys(actual), ...Object.keys(ALLOWED)])) {
  const now = actual[rel] ?? 0, allowed = ALLOWED[rel]?.[0] ?? 0;
  check(now <= allowed, `${rel}: 알림창 ${now}개(목록 ${allowed}개) — 화면 안에 보일 수 없는지 먼저 본다`);
  check(now >= allowed, `${rel}: ${now}개로 줄었다 — 목록의 ${allowed} 를 낮춘다`);
}
console.log(failed ? `${failed}건 어김` : `알림창 검사 통과 (${Object.values(actual).reduce((a, b) => a + b, 0)}개)`);
process.exit(failed ? 1 : 0);
