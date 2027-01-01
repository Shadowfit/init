import type { ConfigContext, ExpoConfig } from 'expo/config';

const AD_PERMISSIONS = [
  'com.google.android.gms.permission.AD_ID',
  'android.permission.ACCESS_ADSERVICES_AD_ID',
  'android.permission.ACCESS_ADSERVICES_ATTRIBUTION',
];

/**
 * app.json 위에 «값이 있을 때만 켜는» 빌드 설정을 얹는다(문서 38 A8, 2026-12-02 결정).
 *
 * Expo 는 app.json 을 먼저 읽어 `config` 로 넘기고, 이 파일의 반환값을 최종 설정으로 쓴다.
 * 정적인 값은 그대로 app.json 에 두고, 계정·프로젝트가 생겨야 정해지는 것만 여기서 켠다:
 *
 * - **Sentry 설정 플러그인**(소스맵 업로드·네이티브 설정): `SENTRY_ORG`·`SENTRY_PROJECT` 가 둘 다 있을 때만.
 *   플러그인을 무조건 넣으면 Sentry 계정이 없는 지금 EAS 빌드가 소스맵 업로드 단계에서 막힐 수 있다.
 *   업로드에는 `SENTRY_AUTH_TOKEN`(EAS 비밀 값)도 필요하다. 앱이 에러를 보내는 것 자체는 플러그인과 무관하게
 *   `EXPO_PUBLIC_SENTRY_DSN` 이 정한다(lib/sentry.ts) — 플러그인 없이 보내면 스택이 축소된 코드 위치로 찍힐 뿐이다.
 * - **OTA(expo-updates)**: `EAS_PROJECT_ID` 가 있을 때만. 없으면 업데이트를 끈 채로 빌드된다.
 *   정책(결정): **JS 만 무선으로** 내보낸다. `runtimeVersion` 을 앱 버전에 묶어서, 네이티브가 바뀌어 앱 버전을
 *   올리면 옛 앱은 새 업데이트를 받지 않는다(스토어 업데이트가 필요). 받은 업데이트는 **다음 실행 때** 적용된다
 *   (`fallbackToCacheTimeout: 0` — 켤 때 다운로드를 기다리지 않는다). 채널은 eas.json 의 빌드 프로파일이 정한다.
 * - **화면 흐름 시험용 안드로이드 패키지 이름**: `E2E_ANDROID_PACKAGE` 가 있을 때만. `expo prebuild` 는 패키지 이름이
 *   없으면 멈추는데, 실제 bundle id·package 는 아직 미정이다(문서 39 D-2). 그래서 CI 의 시험 빌드(app-e2e.yml)만
 *   시험 전용 이름을 넘긴다 — 스토어에 올라갈 이름이 아니다. 정해지면 app.json 의 `android.package` 에 넣고 이 분기는 지운다.
 * - **Google Analytics(Firebase)**: `GOOGLE_SERVICES_JSON`(설정 파일 경로, EAS 파일 비밀 값)이 있을 때만, Android 만.
 *   없으면 네이티브 모듈도 빠진다(react-native.config.js). 보내는 것은 `EXPO_PUBLIC_GA4=1` 이 정한다. 기본은 꺼짐.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const plugins: NonNullable<ExpoConfig['plugins']> = [...(config.plugins ?? [])];

  const sentryOrg = process.env.SENTRY_ORG?.trim();
  const sentryProject = process.env.SENTRY_PROJECT?.trim();
  if (sentryOrg && sentryProject) {
    plugins.push(['@sentry/react-native', { organization: sentryOrg, project: sentryProject }]);
  }

  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON?.trim();
  if (googleServicesFile) plugins.push('@react-native-firebase/app');

  const easProjectId = process.env.EAS_PROJECT_ID?.trim();
  // Android 패키지·iOS 번들 id(결정 D-2) — 스토어 식별자라 한 번 올리면 못 바꾼다. 값은 eas.json 프로파일 env 에서 온다.
  // 시험 빌드(Maestro)는 E2E_ANDROID_PACKAGE 가 앞선다. 릴리스 빌드에서 비어 있으면 scripts/check-release-env.cjs 가 빌드를 멈춘다.
  const androidPackage = process.env.E2E_ANDROID_PACKAGE?.trim() || process.env.ANDROID_PACKAGE?.trim();
  // iOS 앱 ID 는 아직 정하지 않았다(스토어 등록 전). 빌드 프로파일이 넘길 때만 쓴다 — 지금은 시뮬레이터 컴파일 확인용뿐(eas.json ios-simulator).
  const iosBundleId = process.env.IOS_BUNDLE_IDENTIFIER?.trim();

  return {
    ...config,
    name: config.name ?? 'ShadowFit',
    slug: config.slug ?? 'shadowfit',
    plugins,
    android: {
      ...config.android,
      ...(androidPackage ? { package: androidPackage } : {}),
      ...(googleServicesFile
        ? {
            googleServicesFile,
            // Firebase 가 끌고 오는 광고 권한 — 광고 번호를 쓰지 않는다.
            blockedPermissions: [...(config.android?.blockedPermissions ?? []), ...AD_PERMISSIONS],
          }
        : {}),
    },
    ...(iosBundleId ? { ios: { ...config.ios, bundleIdentifier: iosBundleId } } : {}),
    runtimeVersion: { policy: 'appVersion' },
    updates: easProjectId
      ? {
          url: `https://u.expo.dev/${easProjectId}`,
          enabled: true,
          checkAutomatically: 'ON_LOAD',
          fallbackToCacheTimeout: 0,
        }
      : { enabled: false },
    extra: {
      ...config.extra,
      ...(easProjectId ? { eas: { projectId: easProjectId } } : {}),
    },
  };
};
