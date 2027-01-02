import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { COLORS } from '@/constants/Colors';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useMannequinHtml } from '@/components/exercise/useMannequinHtml';
import { parseSceneMessage, type CompareViewHandle, type CompareViewProps } from './types';

/**
 * 3D 운동 비교 장면 (폰). 기존 마네킹 시범 장면에 비교 확장(compareExt)을 켠 WebView 다.
 * 장면이 뜨면 기준 시범 관절을 뽑아 보내고(onReference), 앱이 비교 데이터를 주면 사용자 골격을 그린다.
 */
const MotionCompareView = forwardRef<CompareViewHandle, CompareViewProps>(function MotionCompareView(
  { exercise, onReference, onPosition, onFail }, ref,
) {
  const { html, failed } = useMannequinHtml(exercise, true);
  useEffect(() => { if (failed) onFail?.(); }, [failed, onFail]);
  // react-native-webview 13.16.2 의 타입은 WebView<P = undefined> 라 제네릭을 빼면 props 가 never 가 된다.
  const web = useRef<WebView<object>>(null);
  const run = useCallback((js: string) => web.current?.injectJavaScript(`try{${js}}catch(e){} true;`), []);

  useImperativeHandle(ref, () => ({
    setMotion: (payload) => run(`window.__setMotion(${JSON.stringify(payload)});`),
    play: (on) => run(`window.__play(${on ? 'true' : 'false'});`),
    seek: (frac) => run(`window.__seek(${Number.isFinite(frac) ? frac : 0});`),
    setMode: (mode) => run(`window.__setMode(${JSON.stringify(mode)});`),
    setSpeed: (speed) => run(`window.__speed(${Number.isFinite(speed) ? speed : 1});`),
  }), [run]);

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    const m = parseSceneMessage(e.nativeEvent.data);
    if (!m) return;
    if (m.type === 'reference') onReference(m.cycles);
    else onPosition(m.event);
  }, [onReference, onPosition]);

  return (
    <View style={styles.box}>
      {failed && <Text style={styles.failed}>3D 시범을 불러오지 못했어요. 화면을 다시 열어 주세요.</Text>}
      {html !== null && (
        <WebView<object>
          key={exercise}
          ref={web}
          originWhitelist={['*']}
          source={{ html }}
          style={styles.web}
          onMessage={onMessage}
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          setSupportMultipleWindows={false}
        />
      )}
    </View>
  );
});

export default MotionCompareView;

const styles = StyleSheet.create({
  box: { flex: 1, overflow: 'hidden', borderRadius: 12 },
  web: { flex: 1, backgroundColor: 'transparent' },
  failed: { padding: 16, textAlign: 'center', color: COLORS.textSecondary },
});
