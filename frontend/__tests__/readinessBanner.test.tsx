/**
 * ReadinessBanner 의 우선순위 — 카메라 프레임 실패(2026-12-09 추가)가 어디에 서는지.
 * 오프라인이면 프레임을 아예 안 찍으니 오프라인이 먼저, 프레임이 없으면 AI 에 안 보내 aiError 가 낡으니 카메라가 그다음.
 */
import { deriveReadiness } from '@/components/exercise/ReadinessBanner';

const base = { isRecording: true, isLunge: false, gotResponse: true, aiError: false, lastSkip: null, squat: null, lunge: null };

describe('deriveReadiness — 카메라 프레임 실패', () => {
  it('운동 중 카메라 실패는 오류로 알린다', () => {
    const r = deriveReadiness({ ...base, cameraFailed: true });
    expect(r.tone).toBe('error');
    expect(r.title).toBe('카메라 영상을 가져오지 못했어요');
  });

  it('오프라인이 카메라 실패보다 먼저다', () => {
    expect(deriveReadiness({ ...base, offline: true, cameraFailed: true }).title).toBe('인터넷 연결이 끊겼어요');
  });

  it('카메라 실패가 AI 연결 문제·안 보임보다 먼저다(프레임이 없으면 그 값들은 낡았다)', () => {
    expect(deriveReadiness({ ...base, cameraFailed: true, aiError: true }).title).toBe('카메라 영상을 가져오지 못했어요');
    expect(deriveReadiness({ ...base, cameraFailed: true, lastSkip: 'NO_POSE' }).title).toBe('카메라 영상을 가져오지 못했어요');
  });

  it('운동 전에는 카메라 실패를 띄우지 않는다', () => {
    expect(deriveReadiness({ ...base, isRecording: false, cameraFailed: true }).tone).toBe('idle');
  });

  it('cameraFailed 를 안 주면 예전과 같다', () => {
    expect(deriveReadiness({ ...base, aiError: true }).title).toBe('AI 서버 연결을 확인하고 있어요');
  });
});

describe('deriveReadiness — 다른 사람 감지(TARGET_CHANGED, 2026-12-10)', () => {
  it('대상이 바뀌면 한 명만 들어오게 안내한다', () => {
    const r = deriveReadiness({ ...base, lastSkip: 'TARGET_CHANGED' });
    expect(r.tone).toBe('warn');
    expect(r.title).toBe('다른 사람이 보여요');
  });

  it('사람이 아예 안 보이는 것이 먼저다', () => {
    expect(deriveReadiness({ ...base, lastSkip: 'NO_POSE' }).title).toBe('사람이 보이지 않아요');
  });
});
