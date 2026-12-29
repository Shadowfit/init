import { StyleSheet, Text, View } from 'react-native';
import { COLORS } from '@/constants/Colors';
import type { MannequinExercise } from './mannequin/buildMannequinHtml';
import { useMannequinHtml } from './useMannequinHtml';

interface Props {
  exercise: MannequinExercise;
}

/** 3D 목각인형 시범 (웹). react-native-webview 가 웹을 지원하지 않아 iframe 으로 같은 HTML 을 띄운다. */
export default function MannequinDemo({ exercise }: Props) {
  const { html, failed } = useMannequinHtml(exercise);
  return (
    <View style={styles.box}>
      {failed && <Text style={styles.failed}>3D 시범을 불러오지 못했어요. 화면을 다시 열어 주세요.</Text>}
      {html !== null && (
        <iframe
          key={exercise}
          title="3D 시범"
          srcDoc={html}
          style={{ border: 0, width: '100%', height: '100%', background: 'transparent' }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, overflow: 'hidden' },
  failed: { padding: 16, textAlign: 'center', color: COLORS.textSecondary },
});
