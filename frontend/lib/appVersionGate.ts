import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import axios from 'axios';
import Constants from 'expo-constants';
import { isOutdated, parseMinVersion } from '@/utils/appVersion';

/**
 * 이 앱이 너무 오래됐는지 확인한다. 점검 안내(lib/serviceStatus.ts)처럼 앞단(nginx)의 파일을 읽어서
 * 백엔드가 꺼져 있어도 된다. 앱을 켤 때와 다시 앞으로 올 때 확인한다.
 *
 * 웹은 새로 고치면 최신이라 보지 않는다. 개발 빌드는 EXPO_PUBLIC_VERSION_CHECK=1 일 때만 본다(로컬 확인용).
 */
const enabled = () =>
  Platform.OS !== 'web' && (!__DEV__ || process.env.EXPO_PUBLIC_VERSION_CHECK === '1');

/** 확인할 수 없으면(인터넷 끊김, 5xx) undefined — 앞서 알아낸 것을 그대로 둔다. */
async function fetchOutdated(baseUrl: string): Promise<boolean | undefined> {
  try {
    const res = await axios.get(`${baseUrl}/app-version.json`, { timeout: 5000, validateStatus: () => true });
    if (res.status >= 500) return undefined;
    // 파일이 없으면 404 이고 그것이 평소다.
    const minimum = res.status === 200 ? parseMinVersion(res.data, Platform.OS) : null;
    return isOutdated(Constants.expoConfig?.version, minimum);
  } catch {
    return undefined;
  }
}

export function useUpdateRequired(baseUrl: string): boolean {
  const [outdated, setOutdated] = useState(false);
  useEffect(() => {
    if (!baseUrl || !enabled()) return;
    let mounted = true;
    const check = async () => {
      const found = await fetchOutdated(baseUrl);
      if (mounted && found !== undefined) setOutdated(found);
    };
    void check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void check();
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, [baseUrl]);
  return outdated;
}
