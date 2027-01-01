import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import Button from '@/components/ui/Button';
import { SPACING } from '@/constants/Colors';
import { queryKeys, STALE } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import { recordQuestionService } from '@/services/recordQuestionService';

/** «내 기록에 묻기» 로 가는 버튼. 서버가 켰다고 할 때만 보인다 — 못 물어봤으면 보이지 않는다. */
export default function AskRecordsEntry() {
  const router = useRouter();
  const { data: enabled } = useFocusQuery({
    queryKey: queryKeys.recordQuestion,
    queryFn: () => recordQuestionService.status().then((res) => res.data.enabled),
    staleTime: STALE.profile,
  });
  if (!enabled) return null;
  return <Button title="내 기록에 묻기" variant="outline" onPress={() => router.push('/ask')} style={styles.entry} testID="ask-records" />;
}

const styles = StyleSheet.create({ entry: { marginHorizontal: SPACING.xxl, marginTop: SPACING.xxl } });
