import { useState } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ChevronLeft } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import licenses from '@/constants/licenses.json';

/** 앱에 들어간 오픈소스의 저작권 표시와 라이선스 원문. 목록은 scripts/gen-licenses.cjs 가 만든다. */
export default function LicensesScreen() {
  const router = useRouter();
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <ChevronLeft size={24} color={COLORS.text} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.title} accessibilityRole="header">오픈소스 라이선스</Text>
        <View style={{ width: 24 }} />
      </View>
      <FlatList
        data={licenses.packages}
        extraData={openIndex}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={<Text style={styles.intro}>Shadowpose는 아래 오픈소스로 만들었어요. 이름을 누르면 라이선스 원문을 볼 수 있어요.</Text>}
        renderItem={({ item, index }) => {
          const open = openIndex === index;
          return (
            <View style={styles.item}>
              <TouchableOpacity
                style={styles.row}
                accessibilityRole="button"
                aria-expanded={open}
                onPress={() => setOpenIndex(open ? null : index)}
                activeOpacity={0.7}
              >
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.license}>{item.license}</Text>
              </TouchableOpacity>
              {open && (
                <Text style={styles.text} selectable>
                  {[item.copyright, item.text == null ? '' : licenses.texts[item.text]].filter(Boolean).join('\n\n')}
                </Text>
              )}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SPACING.xxl, paddingVertical: SPACING.lg },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  list: { paddingHorizontal: SPACING.xxl, paddingBottom: SPACING.xxxl },
  intro: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, lineHeight: 20, marginBottom: SPACING.md },
  item: { borderBottomWidth: 1, borderBottomColor: COLORS.cardBorder },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.md, paddingVertical: SPACING.md },
  name: { flex: 1, fontSize: FONT_SIZE.sm, color: COLORS.text },
  license: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  text: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, lineHeight: 18, paddingBottom: SPACING.lg },
});
