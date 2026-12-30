import { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Alert } from '@/utils/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Users, Plus, KeyRound, ChevronRight, Mail, X } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import LoadError from '@/components/ui/LoadError';
import Loading from '@/components/ui/Loading';
import Input from '@/components/ui/Input';
import { groupService } from '@/services/groupService';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import type { Invitation } from '@/types/social';
import CommunityRoute from '@/components/ui/CommunityRoute';
import { errorShape } from '@/utils/apiError';

type Sheet = 'create' | 'join' | null;

// 에러 응답은 {status, message, timestamp} — code 필드가 없어 서버 message(한국어)를 그대로 보여준다
function errorText(e: unknown, fallback: string): string {
  return errorShape(e).response?.data?.message ?? fallback;
}

// 커뮤니티 스위치가 꺼져 있으면 홈으로 — 딥링크·옛 푸시로도 못 연다(components/ui/CommunityRoute.tsx).
export default function GroupsScreenRoute() {
  return (
    <CommunityRoute>
      <GroupsScreen />
    </CommunityRoute>
  );
}

function GroupsScreen() {
  const router = useRouter();
  // 둘을 따로 받는다 — 초대 조회가 실패해도 내 모임은 보인다.
  const mine = useFocusQuery({ queryKey: queryKeys.myGroups, queryFn: () => groupService.listMine().then((res) => res.data) });
  const invites = useFocusQuery({ queryKey: queryKeys.myInvitations, queryFn: () => groupService.listMyInvitations().then((res) => res.data) });
  const groups = mine.data;
  const invitations = (invites.data ?? []).filter((i) => i.status === 'PENDING');

  const [sheet, setSheet] = useState<Sheet>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // 만들기·참여의 오류는 알림창이 아니라 입력칸 아래에 보인다(#1494)
  const [formError, setFormError] = useState<string | undefined>();

  const closeSheet = () => {
    setSheet(null);
    setName('');
    setDescription('');
    setCode('');
    setFormError(undefined);
  };

  const handleCreate = async () => {
    if (!name.trim()) {
      setFormError('모임 이름을 입력해주세요');
      return;
    }
    setFormError(undefined);
    setSubmitting(true);
    try {
      const res = await groupService.create({ name: name.trim(), description: description.trim() || undefined });
      closeSheet();
      // 초대 코드는 바로 여는 모임 화면에 크게 보인다 — 알림창으로 한 번 더 막지 않는다.
      router.push(`/group/${res.data.id}`);
    } catch (caught) {
      setFormError(errorText(caught, '모임을 만들지 못했어요. 잠시 후 다시 시도해주세요.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoin = async () => {
    if (!code.trim()) {
      setFormError('초대 코드를 입력해주세요');
      return;
    }
    setFormError(undefined);
    setSubmitting(true);
    try {
      const res = await groupService.join(code.trim());
      // 모임 상세는 60초 캐시된다 — 예전에 나갔다 다시 들어온 모임이면 «비멤버» 상태가 남아 있을 수 있다.
      queryClient.invalidateQueries({ queryKey: queryKeys.groupAll });
      closeSheet();
      router.push(`/group/${res.data.id}`);
    } catch (caught) {
      setFormError(errorText(caught, '모임에 참여하지 못했어요. 잠시 후 다시 시도해주세요.'));
    } finally {
      setSubmitting(false);
    }
  };

  const respondInvitation = async (inv: Invitation, accept: boolean) => {
    try {
      if (accept) {
        await groupService.acceptInvitation(inv.id);
        queryClient.invalidateQueries({ queryKey: queryKeys.groupAll });
      } else {
        await groupService.declineInvitation(inv.id);
      }
    } catch (caught) {
      const e = errorShape(caught);
      Alert.alert('요청을 처리하지 못했어요', errorText(e, '초대를 처리하지 못했어요.'));
    }
    mine.reload();
    invites.reload();
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <Text style={styles.title}>모임</Text>
          <Text style={styles.subtitle}>친구들과 같이 운동하고 서로 응원해요</Text>
        </View>

        {invites.failed && !mine.failed && <LoadError message="받은 초대를 불러오지 못했어요." onRetry={invites.reload} />}
        {invitations.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>받은 초대</Text>
            {invitations.map((inv) => (
              <View key={inv.id} style={styles.inviteCard}>
                <Mail size={18} color={COLORS.decor} strokeWidth={2} />
                <Text style={styles.inviteText} numberOfLines={1}>
                  <Text style={styles.inviteGroup}>{inv.groupName}</Text> 모임에 초대받았어요
                </Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${inv.groupName} 초대 수락`} style={styles.inviteBtn} onPress={() => respondInvitation(inv, true)}>
                  <Text style={styles.inviteBtnText}>수락</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${inv.groupName} 초대 거절`} onPress={() => respondInvitation(inv, false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <X size={18} color={COLORS.textMuted} strokeWidth={2} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>내 모임</Text>
          {mine.failed && (
            <LoadError
              message={groups ? '새로 불러오지 못해 전에 받은 목록을 보여드려요.' : '모임을 불러오지 못했어요. 네트워크를 확인해주세요.'}
              onRetry={() => { mine.reload(); invites.reload(); }}
            />
          )}
          {mine.loading ? (
            <Loading />
          ) : groups?.length === 0 ? (
            // 다음 행동(만들기·참여)은 바로 아래 버튼 둘이다
            <EmptyState Icon={Users} title="아직 참여한 모임이 없어요" message="모임을 만들거나 친구의 초대 코드로 참여해보세요" />
          ) : (
            groups?.map((g) => (
              <TouchableOpacity
                accessibilityRole="button"
                key={g.id}
                style={styles.groupCard}
                activeOpacity={0.8}
                onPress={() => router.push(`/group/${g.id}`)}
              >
                <View style={styles.groupIcon}>
                  <Users size={20} color={COLORS.decor} strokeWidth={2} />
                </View>
                <View style={styles.groupInfo}>
                  <Text style={styles.groupName} numberOfLines={1}>{g.name}</Text>
                  {!!g.description && <Text style={styles.groupDesc} numberOfLines={1}>{g.description}</Text>}
                </View>
                <ChevronRight size={18} color={COLORS.textMuted} strokeWidth={2} />
              </TouchableOpacity>
            ))
          )}
        </View>

        <View style={styles.actions}>
          <Button
            title="모임 만들기"
            icon={<Plus size={18} color={COLORS.onAction} strokeWidth={2.5} />}
            onPress={() => setSheet('create')}
          />
          <Button
            title="초대 코드로 참여"
            variant="outline"
            icon={<KeyRound size={18} color={COLORS.action} strokeWidth={2.5} />}
            onPress={() => setSheet('join')}
          />
        </View>
        <View style={{ height: 80 }} />
      </ScrollView>

      {/* 만들기 / 코드 참여 시트 */}
      <Modal visible={sheet !== null} transparent animationType="fade" onRequestClose={closeSheet}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{sheet === 'create' ? '모임 만들기' : '초대 코드로 참여'}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="닫기" onPress={closeSheet} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <X size={22} color={COLORS.textSecondary} strokeWidth={2} />
              </TouchableOpacity>
            </View>

            {sheet === 'create' ? (
              <>
                <Input label="모임 이름" placeholder="예: 우리 진짜 거북목 되지 말자" value={name} onChangeText={setName} error={formError} maxLength={50} containerStyle={styles.field} />
                <Input label="한 줄 소개 (선택)" placeholder="모임을 소개해주세요" value={description} onChangeText={setDescription} maxLength={200} containerStyle={styles.field} />
              </>
            ) : (
              <Input
                label="초대 코드"
                placeholder="8자리 코드"
                value={code}
                onChangeText={setCode}
                error={formError}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={12}
                containerStyle={styles.field}
              />
            )}

            {/* §3-G 가입 = 동의 고지 — 같은 모임 사람에게 출석 여부·연속일수가 보인다 */}
            <Text style={styles.notice}>
              참여하면 모임 사람들에게 내 출석 여부와 연속 운동일수가 보여요. 자세 점수·운동 상세는 공개되지 않아요.
            </Text>

            <Button
              title={sheet === 'create' ? '만들기' : '참여하기'}
              loading={submitting}
              onPress={sheet === 'create' ? handleCreate : handleJoin}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  scroll: { paddingBottom: SPACING.xxxl },
  header: { paddingHorizontal: SPACING.xxl, paddingVertical: SPACING.md },
  title: { fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.text },
  subtitle: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },
  section: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.lg },
  sectionTitle: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.sm },

  inviteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  inviteText: { flex: 1, fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },
  inviteGroup: { fontWeight: '700', color: COLORS.text },
  inviteBtn: { backgroundColor: COLORS.action, borderRadius: RADIUS.full, paddingHorizontal: SPACING.md, paddingVertical: 6 },
  inviteBtnText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.onAction },

  groupCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  groupIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.decorSurface, alignItems: 'center', justifyContent: 'center' },
  groupInfo: { flex: 1 },
  groupName: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  groupDesc: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },

  actions: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.xl, gap: SPACING.sm },

  backdrop: { flex: 1, backgroundColor: COLORS.overlay, justifyContent: 'center', paddingHorizontal: SPACING.xl },
  sheet: { backgroundColor: COLORS.surface, borderRadius: RADIUS.xl, borderWidth: 1, borderColor: COLORS.cardBorder, padding: SPACING.xl },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.lg },
  sheetTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  field: { marginBottom: SPACING.md },
  notice: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted, lineHeight: 18, marginBottom: SPACING.lg },
});
