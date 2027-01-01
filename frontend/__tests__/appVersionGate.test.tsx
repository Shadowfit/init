import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import axios from 'axios';
import { useUpdateRequired } from '@/lib/appVersionGate';
import { isOutdated, parseMinVersion } from '@/utils/appVersion';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.9.0' } } }));

describe('버전 비교', () => {
  it.each([
    ['1.9.0', '1.10.0', true],
    ['1.10.0', '1.9.0', false],
    ['1.2', '1.2.0', false],
    ['1.2.0', '1.2.1', true],
    ['1.0.0', null, false],
    [undefined, '9.0.0', false],
  ])('현재 %s, 최소 %s → %s', (current, minimum, expected) => {
    expect(isOutdated(current, minimum)).toBe(expected);
  });

  it('형식이 틀린 값은 버린다', () => {
    for (const body of [null, 'x', {}, { ios: 'v2' }, { ios: 2 }, { ios: '1.0.0.1' }]) {
      expect(parseMinVersion(body, 'ios')).toBeNull();
    }
    expect(parseMinVersion({ ios: '2.0' }, 'ios')).toBe('2.0');
  });
});

describe('useUpdateRequired', () => {
  const previous = process.env.EXPO_PUBLIC_VERSION_CHECK;
  beforeAll(() => { process.env.EXPO_PUBLIC_VERSION_CHECK = '1'; });
  afterAll(() => { process.env.EXPO_PUBLIC_VERSION_CHECK = previous; });
  afterEach(() => jest.restoreAllMocks());

  function Probe() {
    return <Text>{useUpdateRequired('https://api.example.test') ? 'old' : 'ok'}</Text>;
  }

  async function render(): Promise<string> {
    let tree!: ReactTestRenderer;
    await act(async () => { tree = create(<Probe />); });
    const text = tree.root.findByType(Text).props.children as string;
    await act(async () => tree.unmount());
    return text;
  }

  it.each([
    ['최소 버전보다 낮으면 막는다', { status: 200, data: { ios: '2.0.0', android: '2.0.0' } }, 'old'],
    ['같으면 통과', { status: 200, data: { ios: '1.9.0', android: '1.9.0' } }, 'ok'],
    ['파일이 없으면 통과', { status: 404, data: '' }, 'ok'],
    ['서버 오류면 통과', { status: 503, data: { ios: '2.0.0' } }, 'ok'],
  ])('%s', async (_name, response, expected) => {
    const get = jest.spyOn(axios, 'get').mockResolvedValue(response);
    expect(await render()).toBe(expected);
    expect(get).toHaveBeenCalledWith('https://api.example.test/app-version.json', expect.anything());
  });

  it('인터넷이 끊겨도 통과', async () => {
    jest.spyOn(axios, 'get').mockRejectedValue(new Error('network'));
    expect(await render()).toBe('ok');
  });
});
