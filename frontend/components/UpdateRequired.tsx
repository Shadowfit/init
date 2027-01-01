import { useState } from 'react';
import { Linking, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import Button from '@/components/ui/Button';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';

/**
 * 최소 버전보다 낮은 앱을 덮는 화면. 닫을 수 없어(안드로이드 뒤로가기도 무시) ✕ 가 있는 ui/Dialog 를 쓰지 않는다.
 * iOS 는 App Store 번호가 아직 없어 버튼 없이 안내만 보인다.
 */
export default function UpdateRequired() {
  const androidId = Platform.OS === 'android' ? Constants.expoConfig?.android?.package : undefined;
  const [failed, setFailed] = useState(false);
  const openStore = async () => {
    try {
      await Linking.openURL(`market://details?id=${androidId}`);
    } catch {
      setFailed(true);
    }
  };
  return (
    <Modal visible animationType="none" onRequestClose={() => {}}>
      <View style={styles.wrap}>
        <Text style={styles.title} accessibilityRole="header">업데이트가 필요해요</Text>
        <Text style={styles.body}>
          지금 버전은 더 쓸 수 없어요. 스토어에서 최신 버전으로 업데이트해 주세요.
        </Text>
        {androidId ? <Button title="업데이트하기" onPress={() => void openStore()} /> : null}
        {failed ? (
          <Text style={styles.body} accessibilityRole="alert">
            스토어를 열 수 없어요. 스토어에서 Shadowpose를 찾아 업데이트해 주세요.
          </Text>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    justifyContent: 'center',
    gap: SPACING.lg,
    padding: SPACING.xxl,
    backgroundColor: COLORS.background,
  },
  title: { fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  body: { fontSize: FONT_SIZE.md, color: COLORS.text, textAlign: 'center' },
});
