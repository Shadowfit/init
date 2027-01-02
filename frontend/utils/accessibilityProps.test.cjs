// 누를 수 있는 요소와 입력창에 스크린리더용 이름·역할이 있는지 소스를 읽어 확인한다(문서 38 F6).
//
// 화면마다 시험을 쓰지 않는 이유: 새 버튼을 만들 때 빠뜨리는 것이 문제라, 새 화면까지 저절로 걸려야 한다.
//   - TouchableOpacity·Pressable: accessibilityRole 이 있고, 안에 글자가 없으면 accessibilityLabel 도 있어야 한다
//   - onPress 를 준 Card: 역할은 부품이 붙인다. 안에 글자가 없으면 accessibilityLabel 이 있어야 한다
//   - Image: accessibilityLabel 이 있어야 한다(사진의 대체 텍스트)
//   - TextInput·Slider·Switch: accessibilityLabel 이 있어야 한다(자리표시자는 입력하면 사라진다)
// 못 잡는 것: 조건에 따라 글자가 아이콘으로 바뀌는 버튼, 이름이 뜻에 맞는지.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');

const ROOT = path.join(__dirname, '..');

const TOUCHABLE = /^(TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback|Pressable)$/;
const FIELD = /^(TextInput|Slider|Switch|Image)$/;

function check(source, file) {
  const ast = babel.parseSync(source, {
    filename: file, configFile: false, babelrc: false, parserOpts: { plugins: ['jsx', 'typescript'] },
  });
  const problems = [];
  babel.traverse(ast, {
    JSXElement(p) {
      const open = p.node.openingElement;
      const name = open.name.name;
      const props = new Set(open.attributes.filter((a) => a.name).map((a) => a.name.name));
      const report = (what) => problems.push(`${file}:${open.loc.start.line} <${name}> ${what}`);
      if (FIELD.test(name) && !props.has('accessibilityLabel')) report('accessibilityLabel 없음');
      const card = name === 'Card' && props.has('onPress');
      if (!card && !TOUCHABLE.test(name)) return;
      if (!card && !props.has('accessibilityRole')) report('accessibilityRole 없음');
      let hasText = false;
      p.traverse({ JSXOpeningElement(c) { if (c.node.name.name === 'Text') hasText = true; } });
      if (!hasText && !props.has('accessibilityLabel')) report('글자가 없는데 accessibilityLabel 없음');
    },
  });
  return problems;
}

function* tsxFiles(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__') yield* tsxFiles(full); } else if (e.name.endsWith('.tsx')) yield full;
  }
}

let passed = 0;
function test(name, fn) { fn(); passed += 1; console.log(`  ok ${name}`); }

test('검사가 실제로 잡는다 — 역할 없는 버튼, 이름 없는 아이콘 버튼·입력창', () => {
  assert.equal(check('<TouchableOpacity><Text>확인</Text></TouchableOpacity>', 'a.tsx').length, 1);
  assert.equal(check('<Pressable accessibilityRole="button"><Icon /></Pressable>', 'a.tsx').length, 1);
  assert.equal(check('<Card onPress={f}><Icon /></Card>', 'a.tsx').length, 1);
  assert.equal(check('<Card onPress={f}><Text>열기</Text></Card>', 'a.tsx').length, 0);
  assert.equal(check('<Image source={s} />', 'a.tsx').length, 1);
  assert.equal(check('<TextInput placeholder="제목" />', 'a.tsx').length, 1);
  assert.equal(check('<Pressable accessibilityRole="button" accessibilityLabel="닫기"><Icon /></Pressable>', 'a.tsx').length, 0);
});

test('앱 화면과 컴포넌트에 빠진 곳이 없다', () => {
  const problems = [];
  let count = 0;
  for (const dir of ['app', 'components']) {
    for (const full of tsxFiles(path.join(ROOT, dir))) {
      const rel = path.relative(ROOT, full).split(path.sep).join('/');
      count += 1;
      if (rel === 'components/ui/Card.tsx') continue; // 내용을 밖에서 받는다 — 쓰는 곳을 위에서 본다
      problems.push(...check(fs.readFileSync(full, 'utf8'), rel));
    }
  }
  assert.ok(count > 40, `읽은 파일이 너무 적다: ${count}`);
  assert.deepEqual(problems, [], `접근성 속성이 빠졌다:\n${problems.join('\n')}`);
});

console.log(`${passed} passed, 0 failed`);
