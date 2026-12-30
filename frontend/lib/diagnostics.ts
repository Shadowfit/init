import { Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { lastErrorId } from '@/services/lastError';
import type { InquiryDiagnostics } from '@/types/inquiry';
import { appVersion, loadChoice } from './devicePose/choiceStore';

/**
 * 문의에 함께 보낼 기기 정보(#1507). 화면이 보내기 전에 그대로 보여 주고, 회원이 뺄 수 있다.
 * 관절 좌표, 키·몸무게, 이름·이메일은 담지 않는다. 길이는 서버 InquiryDiagnostics 의 한도에 맞춰 자른다 — 넘으면 문의까지 거절된다.
 */
export async function collectDiagnostics(): Promise<InquiryDiagnostics> {
  const [choice, net] = await Promise.all([loadChoice(), NetInfo.fetch().catch(() => null)]);
  const c = Platform.constants as { Release?: string; Model?: string } | undefined;
  const os = Platform.OS === 'android' ? `Android ${c?.Release ?? ''}`
    : Platform.OS === 'ios' ? `iOS ${Platform.Version}` : '웹 브라우저';
  const id = lastErrorId();
  return {
    appVersion: appVersion().slice(0, 20),
    os: os.trim().slice(0, 40),
    device: c?.Model?.slice(0, 60),
    poseModel: choice?.choice,
    fps: choice?.fps == null ? undefined : Math.min(choice.fps, 999),
    network: net == null || net.type === 'unknown' ? undefined
      : net.type === 'wifi' || net.type === 'cellular' || net.type === 'none' ? net.type : 'other',
    errorId: id && /^[A-Za-z0-9-]{1,64}$/.test(id) ? id : undefined,
  };
}

const POSE_MODEL = { full: '기본', lite: '가벼운 모델', unsupported: '지원하지 않는 기기' } as const;
const NETWORK = { wifi: '와이파이', cellular: '모바일 데이터', none: '연결 안 됨', other: '그 밖의 연결' } as const;

/** 화면에 보여 줄 줄. 보내는 값은 빠짐없이 여기 나온다(diagnostics.test 가 지킨다). */
export function diagnosticLines(d: InquiryDiagnostics): string[] {
  const rows: [string, string | null | undefined][] = [
    ['앱 버전', d.appVersion],
    ['운영체제', d.os],
    ['기기', d.device],
    ['자세 인식', d.poseModel && POSE_MODEL[d.poseModel as keyof typeof POSE_MODEL]],
    ['처리 속도', d.fps == null ? null : `1초에 ${d.fps}장`],
    ['연결', d.network && NETWORK[d.network as keyof typeof NETWORK]],
    ['마지막 오류의 문의 번호', d.errorId],
  ];
  return rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
}
