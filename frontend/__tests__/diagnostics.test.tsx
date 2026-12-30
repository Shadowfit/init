/** 문의에 붙는 기기 정보(#1507) — 서버 한도에 맞추고, 보내는 값은 화면에 빠짐없이 보이고, 앞 계정의 오류 번호는 주지 않는다. */
const mockChoice = jest.fn();
const mockNet = jest.fn();
jest.mock('@/lib/devicePose/choiceStore', () => ({ appVersion: () => '1.0.0', loadChoice: () => mockChoice() }));
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { fetch: () => mockNet() } }));

import { collectDiagnostics, diagnosticLines } from '@/lib/diagnostics';
import { noteServerError } from '@/services/lastError';
import { bumpSessionVersion } from '@/services/sessionVersion';

beforeEach(() => {
  mockChoice.mockResolvedValue({ choice: 'lite', fps: 8.4 });
  mockNet.mockResolvedValue({ type: 'wifi' });
});

it('보내는 값이 화면에 모두 보인다', async () => {
  noteServerError('3f2a-01');
  const d = await collectDiagnostics();
  expect(d).toMatchObject({ appVersion: '1.0.0', poseModel: 'lite', fps: 8.4, network: 'wifi', errorId: '3f2a-01' });
  expect(diagnosticLines(d)).toHaveLength(Object.values(d).filter((v) => v !== undefined).length);
  // 새 항목을 더하면 여기와 서버 InquiryDiagnostics, 처리방침 1절을 함께 고친다
  expect(Object.keys(d).sort()).toEqual(['appVersion', 'device', 'errorId', 'fps', 'network', 'os', 'poseModel']);
});

it('모르는 값은 비우고, 다른 계정으로 들어오면 앞 사람의 오류 번호를 주지 않는다', async () => {
  noteServerError('3f2a-02');
  bumpSessionVersion();
  mockChoice.mockResolvedValue(null);
  mockNet.mockRejectedValue(new Error('no'));
  const d = await collectDiagnostics();
  expect(d.errorId).toBeUndefined();
  expect(d.poseModel).toBeUndefined();
  expect(d.network).toBeUndefined();

  noteServerError('이상한 번호!');
  expect((await collectDiagnostics()).errorId).toBeUndefined();
});
