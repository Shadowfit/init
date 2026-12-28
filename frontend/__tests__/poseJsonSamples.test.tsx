/** 관절 좌표 JSON 표본(samples/pose-json, #1445)을 리포트 자세 그림이 읽는지 본다. 형식은 docs/23-pose-json-format.md. */
import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react-native';
import PoseSnapshot from '@/components/report/PoseSnapshot';

const dir = path.resolve(__dirname, '../../samples/pose-json');
const read = (name: string) => fs.readFileSync(path.join(dir, `${name}.json`), 'utf8');

// 마네킹 기준(관절 8개)은 리포트 그림의 입력이 아니다 — 그림은 사용자 프레임(33관절)만 받는다.
it.each(['user-frame', 'reference-video', 'reference-video-no-marker'])('%s 를 그린다', async (name) => {
  await render(<PoseSnapshot jointCoordinates={read(name)} />);
  expect(screen.toJSON()).not.toBeNull();
});

it('이름이 바뀐 좌표는 그리지 않는다', async () => {
  await render(<PoseSnapshot jointCoordinates={read('user-frame').replaceAll('"x":', '"px":')} />);
  expect(screen.toJSON()).toBeNull();
});
