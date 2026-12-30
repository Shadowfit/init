import { useEffect, useState } from 'react';
import { View, ActivityIndicator, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { COLORS, SPACING } from '@/constants/Colors';

/** 이보다 빨리 끝나는 조회에는 빙글이를 보이지 않는다 — 잠깐 떴다 사라지면 화면이 깜빡인다(#1493). */
export const LOADING_DELAY_MS = 250;

/** 보여 줄 값이 아직 없고 받는 중. 자리는 처음부터 잡아 두어 빙글이가 나올 때 아래가 밀리지 않는다. */
export default function Loading({ style }: { style?: StyleProp<ViewStyle> }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={[styles.wrap, style]} testID="loading">
      {shown && <ActivityIndicator color={COLORS.progress} accessibilityLabel="불러오는 중" />}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { minHeight: 20 + SPACING.xl * 2, alignItems: 'center', justifyContent: 'center' },
});
