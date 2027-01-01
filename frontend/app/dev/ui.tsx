import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Checkbox from '@/components/ui/Checkbox';
import Dialog from '@/components/ui/Dialog';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import LoadError from '@/components/ui/LoadError';
import ListRow from '@/components/ui/ListRow';
import Loading from '@/components/ui/Loading';
import SyncScore from '@/components/ui/SyncScore';
import TabSwitch from '@/components/ui/TabSwitch';
import { Users } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';

const LONG = '글자가 길어져 한 줄에 다 들어가지 않을 때';
const noop = () => {};

/**
 * 공용 부품과 디자인 값을 한곳에서 보는 개발용 화면(#1500). 개발 서버에서 `/dev/ui` 로 연다. 출시 빌드에서는 홈으로 보낸다.
 * 부품을 더하거나 상태를 늘리면 여기에도 넣는다 — 쓰는 기준은 docs/34-ui-components.md.
 */
export default function UiCatalogRoute() {
  return __DEV__ ? <UiCatalog /> : <Redirect href="/" />;
}

function UiCatalog() {
  const [checked, setChecked] = useState(false);
  const [tab, setTab] = useState(0);
  const [dialog, setDialog] = useState<'none' | 'short' | 'long' | 'busy'>('none');

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.h1} accessibilityRole="header">공용 부품</Text>

        <Section title="Button">
          {(['primary', 'outline', 'ghost'] as const).map((variant) => (
            <View key={variant} style={styles.row}>
              {(['sm', 'md', 'lg'] as const).map((size) => (
                <Button key={size} title={`${variant} ${size}`} variant={variant} size={size} onPress={noop} />
              ))}
            </View>
          ))}
          <View style={styles.row}>
            <Button title="못 누름" size="md" disabled onPress={noop} />
            <Button title="보내는 중" size="md" loading onPress={noop} />
          </View>
          <Button title={LONG} size="md" onPress={noop} style={styles.narrow} />
        </Section>

        <Section title="Input">
          <Input label="기본" placeholder="예시 글자" />
          <Input label="입력함" value="입력한 값" onChangeText={noop} />
          <Input label="틀린 값" value="잘못된 값" onChangeText={noop} error="무엇을 고쳐야 하는지 적어요" />
          <Input label="비밀번호" value="password" onChangeText={noop} isPassword />
        </Section>

        <Section title="Checkbox · TabSwitch">
          <Checkbox label="동의 항목" tag="필수" checked={checked} onToggle={() => setChecked((v) => !v)} onView={noop} />
          <Checkbox label="고르지 않아 막힘" tag="필수" checked={false} error onToggle={noop} />
          <TabSwitch tabs={['로그인', '회원가입']} activeIndex={tab} onTabChange={setTab} />
        </Section>

        <Section title="Card">
          <Card><Text style={styles.text}>보기만 하는 카드</Text></Card>
          <Card onPress={noop}><Text style={styles.text}>누르는 카드</Text></Card>
          <Card style={styles.highlight}><Text style={styles.text}>눈에 띄어야 하는 카드</Text></Card>
        </Section>

        <Section title="Dialog">
          <View style={styles.row}>
            <Button title="짧은 창" size="sm" variant="outline" onPress={() => setDialog('short')} />
            <Button title="긴 창" size="sm" variant="outline" onPress={() => setDialog('long')} />
            <Button title="보내는 중" size="sm" variant="outline" onPress={() => { setDialog('busy'); setTimeout(() => setDialog('none'), 3000); }} />
          </View>
        </Section>

        <Section title="ListRow">
          <ListRow title="눌리는 줄" sub="설명 한 줄" Icon={Users} onPress={noop} />
          <ListRow title="표시와 값" badge="새 답변" right={<Text style={styles.sub}>값</Text>} onPress={noop} />
          <ListRow title="누르지 않는 줄" sub="> 가 붙지 않아요" />
          <ListRow title={LONG + LONG} sub={LONG + LONG + LONG} right={<SyncScore rate={59} />} onPress={noop} />
          <ListRow card={false} title="창 안의 줄" Icon={Users} onPress={noop} />
        </Section>

        <Section title="EmptyState · LoadError · Loading">
          <EmptyState Icon={Users} title="아직 없어요" message="언제 채워지는지 적어요" action={{ label: '다음 할 일', onPress: noop }} />
          <LoadError onRetry={noop} />
          <Loading />
        </Section>

        <Section title="SyncScore">
          <View style={styles.row}>
            {[92, 80, 79, 60, 59, null].map((rate) => <SyncScore key={String(rate)} rate={rate} style={styles.score} />)}
            <SyncScore rate={72} rough style={styles.score} />
            <SyncScore rate={null} emptyLabel="측정 전" />
          </View>
        </Section>

        <Section title="글자 크기 FONT_SIZE">
          {Object.entries(FONT_SIZE).map(([name, size]) => (
            <Text key={name} style={[styles.text, { fontSize: size }]}>{name} {size}</Text>
          ))}
        </Section>

        <Section title="간격 SPACING · 둥글기 RADIUS">
          {Object.entries(SPACING).map(([name, size]) => (
            <View key={name} style={styles.row}>
              <View style={[styles.space, { width: size }]} />
              <Text style={styles.sub}>{name} {size}</Text>
            </View>
          ))}
          <View style={styles.row}>
            {Object.entries(RADIUS).map(([name, radius]) => (
              <View key={name} style={[styles.radius, { borderRadius: radius }]}><Text style={styles.sub}>{name}</Text></View>
            ))}
          </View>
        </Section>

        <Section title="색 COLORS">
          <View style={styles.row}>
            {Object.entries(COLORS).map(([name, color]) => (
              <View key={name} style={styles.swatch}>
                <View style={[styles.color, { backgroundColor: color }]} />
                <Text style={styles.sub}>{name}</Text>
              </View>
            ))}
          </View>
        </Section>
      </ScrollView>

      <Dialog
        visible={dialog !== 'none'}
        title={dialog === 'busy' ? '보내는 중에는 안 닫혀요' : '창 제목'}
        busy={dialog === 'busy'}
        onClose={() => setDialog('none')}
        footer={<Button title="창 닫기" size="md" loading={dialog === 'busy'} onPress={() => setDialog('none')} />}
      >
        {Array.from({ length: dialog === 'long' ? 40 : 1 }, (_, i) => (
          <Text key={i} style={styles.text}>{dialog === 'long' ? `${i + 1}. ${LONG}` : '창 내용'}</Text>
        ))}
      </Dialog>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.h2} accessibilityRole="header">{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.xl, gap: SPACING.xxxl },
  h1: { fontSize: FONT_SIZE.xxl, fontWeight: '700', color: COLORS.text },
  h2: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textSecondary },
  section: { gap: SPACING.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  narrow: { width: 180 },
  text: { fontSize: FONT_SIZE.md, color: COLORS.text },
  sub: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  score: { fontSize: FONT_SIZE.lg, fontWeight: '700' },
  highlight: { borderColor: COLORS.highlight },
  space: { height: SPACING.md, backgroundColor: COLORS.info },
  radius: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.textMuted },
  swatch: { width: 92, gap: SPACING.xs },
  color: { height: 32, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: COLORS.border },
});
