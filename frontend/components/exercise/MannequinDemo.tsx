import { StyleSheet, Text, View } from 'react-native';
import { COLORS } from '@/constants/Colors';
import { WebView } from 'react-native-webview';
import type { MannequinExercise } from './mannequin/buildMannequinHtml';
import { useMannequinHtml } from './useMannequinHtml';

interface Props {
  exercise: MannequinExercise;
}

/**
 * 3D 목각인형 시범 (폰). three.js 장면을 WebView 에 띄운다.
 * 카메라와 동시에 돌리면 폰이 버벅일 수 있어서, 화면 쪽에서 운동 중에는 아예 마운트하지 않는다.
 */
export default function MannequinDemo({ exercise }: Props) {
  const { html, failed } = useMannequinHtml(exercise);
  return (
    <View style={styles.box}>
      {failed && <Text style={styles.failed}>3D 시범을 불러오지 못했어요. 화면을 다시 열어 주세요.</Text>}
      {html !== null && (
        <WebView
          key={exercise}
          originWhitelist={['*']}
          source={{ html }}
          style={styles.web}
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          setSupportMultipleWindows={false}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, overflow: 'hidden' },
  web: { flex: 1, backgroundColor: 'transparent' },
  failed: { padding: 16, textAlign: 'center', color: COLORS.textSecondary },
});
