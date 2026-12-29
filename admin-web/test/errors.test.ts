import { describe, expect, it } from 'vitest';
import { errorMessage } from '../src/errors';

describe('errorMessage', () => {
  it('Error 는 그 문장을 돌려준다', () => expect(errorMessage(new Error('이미 있는 이름이에요.'))).toBe('이미 있는 이름이에요.'));
  it('Error 가 아니거나 문장이 없으면 대신 쓸 문장을 돌려준다', () => {
    for (const thrown of [undefined, null, 'x', { message: 'x' }, new Error('')]) expect(errorMessage(thrown, '실패')).toBe('실패');
  });
});
