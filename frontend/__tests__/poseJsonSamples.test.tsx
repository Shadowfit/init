/** 관절 좌표 JSON 표본(samples/pose-json, #1445)을 리포트 자세 그림이 읽는지 본다. 형식은 docs/23-pose-json-format.md. */
import { render, screen } from '@testing-library/react-native';
import PoseSnapshot from '@/components/report/PoseSnapshot';

// 앱에는 노드 타입이 없어 require 로 가져온다.
const fs = require('fs');
const read = (name: string): string => fs.readFileSync(`../samples/pose-json/${name}.json`, 'utf8');

// 마네킹 기준(관절 8개)은 리포트 그림의 입력이 아니다 — 그림은 사용자 프레임(33관절)만 받는다.
it.each(['user-frame', 'reference-video', 'reference-video-no-marker'])('%s 를 그린다', async (name) => {
  await render(<PoseSnapshot jointCoordinates={read(name)} />);
  expect(screen.toJSON()).not.toBeNull();
});

it('이름이 바뀐 좌표는 그리지 않는다', async () => {
  await render(<PoseSnapshot jointCoordinates={read('user-frame').replaceAll('"x":', '"px":')} />);
  expect(screen.toJSON()).toBeNull();
});

it('관절 순서가 바뀌어도 같은 그림을 그린다', async () => {
  const sample = read('user-frame');
  const first = await render(<PoseSnapshot jointCoordinates={sample} />);
  const expected = first.toJSON();
  await first.unmount();
  const reversed = JSON.stringify(JSON.parse(sample).reverse());
  const second = await render(<PoseSnapshot jointCoordinates={reversed} />);
  expect(expected).not.toBeNull();
  expect(second.toJSON()).toEqual(expected);
});

it('관절 하나가 빠지면 그리지 않는다', async () => {
  const joints = JSON.parse(read('user-frame'));
  joints[25] = { ...joints[24] }; // 개수는 33개지만 25번이 없다
  await render(<PoseSnapshot jointCoordinates={JSON.stringify(joints)} />);
  expect(screen.toJSON()).toBeNull();
});
