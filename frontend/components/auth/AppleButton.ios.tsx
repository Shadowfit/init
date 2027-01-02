import * as AppleAuthentication from 'expo-apple-authentication';
import { RADIUS } from '@/constants/Colors';

/** Apple 이 정한 모양의 버튼 — 로고와 문구를 직접 그리지 않는다(심사 지침). */
export default function AppleButton({ onPress }: { onPress: () => void }) {
  return (
    <AppleAuthentication.AppleAuthenticationButton
      buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
      cornerRadius={RADIUS.md}
      style={{ height: 48 }}
      onPress={onPress}
      testID="social-apple"
    />
  );
}
