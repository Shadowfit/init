import { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Platform } from 'react-native';
import { Alert } from '@/utils/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import Slider from '@react-native-community/slider';
import { useRouter, useFocusEffect } from 'expo-router';
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Ruler,
  Weight,
  UserCog,
  Megaphone,
  LogOut,
  Sprout,
  Crosshair,
  Apple,
  HeartPulse,
  Volume2,
  Mail,
  ShieldAlert,
  FileText,
  type LucideIcon,
} from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import Card from '@/components/ui/Card';
import ListRow from '@/components/ui/ListRow';
import { useAuthStore } from '@/stores/authStore';
import { queryClient, queryKeys, STALE } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import LoadError from '@/components/ui/LoadError';
import { memberService } from '@/services/memberService';
import { consentService } from '@/services/consentService';
import { preferenceService } from '@/services/preferenceService';
import type { TtsPreference } from '@/types/preference';
import { COMMUNITY_ENABLED, GA4_ENABLED, GA4_NOTICE } from '@/constants/features';
import { inquiryService } from '@/services/inquiryService';
import { noticeService } from '@/services/noticeService';
import { hasNewNotice } from '@/lib/noticeSeen';
import { openLegalDocument } from '@/utils/legalLinks';
import { showHealthNotice } from '@/lib/healthNotice';
import { errorShape } from '@/utils/apiError';

// 백엔드 WorkoutLevel: STARTER < BEGINNER < INTERMEDIATE < ADVANCED < EXPERT
const LEVEL_MAP: Record<string, { label: string; desc: string }> = {
  STARTER: { label: '입문', desc: '운동 자세, 운동 루틴 등 아무것도 몰라요' },
  BEGINNER: { label: '초급', desc: '자세는 조금 알지만 무슨 운동을 해야 할지 몰라요' },
  INTERMEDIATE: { label: '중급', desc: '운동 자세를 잘 알고, 나만의 루틴이 있어요' },
  ADVANCED: { label: '고급', desc: '운동을 직업으로 삼을 만큼의 지식이 있어요' },
  EXPERT: { label: '전문가', desc: '운동 선수급의 지식과 경험을 갖고 있어요' },
};

// 백엔드 SelectedPersona: BEGINNER, ADVANCED, DIET, REHAB
const PERSONA_MAP: Record<string, { Icon: LucideIcon; label: string; desc: string }> = {
  BEGINNER: { Icon: Sprout, label: '헬린이', desc: '친절하고 격려하는 초보 친화 코치' },
  ADVANCED: { Icon: Crosshair, label: 'FM 교관', desc: '엄격하고 체계적인 군대식 트레이너' },
  DIET: { Icon: Apple, label: '다이어터', desc: '가볍고 부담 없는 말투로 안내' },
  REHAB: { Icon: HeartPulse, label: '천천히 코치', desc: '무리하지 않게, 천천히 안내' },
};

export default function MyPageScreen() {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const deleteAccount = useAuthStore((s) => s.deleteAccount);
  const user = useAuthStore((s) => s.user);
  const usageAgreed = useAuthStore((s) => s.usageAgreed);
  const setUsageConsent = useAuthStore((s) => s.setUsageConsent);

  const email = user?.email ?? '';
  const enabled = email !== '';
  // 내 정보와 소리 설정은 5분 안에는 캐시를 쓴다 — 이 앱 안에서 고칠 때만 바뀐다. 고치는 곳이 캐시를 갱신·무효화한다
  // (소리는 아래 핸들러, 온보딩 저장은 `(onboarding)/index.tsx`) 라서 수정하고 돌아오면 바로 새 값이다.
  const profileQuery = useFocusQuery({
    queryKey: queryKeys.onboarding(email),
    queryFn: () => memberService.getOnboarding(email).then((res) => res.data),
    staleTime: STALE.profile,
    enabled,
  });
  const ttsQuery = useFocusQuery({
    queryKey: queryKeys.tts(email),
    queryFn: () => preferenceService.getTts().then((res) => res.data),
    staleTime: STALE.profile,
    enabled,
  });
  const profile = profileQuery.data;
  const tts = ttsQuery.data;
  // 받지 못한 값을 «미설정» 이라고 하면 저장한 설정이 지워진 줄 안다.
  const unset = profile ? '미설정' : profileQuery.loading ? '불러오는 중' : '-';

  // 문의 답변이 왔는지, 안 본 공지가 있는지. 답변은 들어올 때마다 새로 본다(읽고 돌아오면 바로 사라져야 한다). 실패하면 표시만 안 한다.
  const unreadAnswers = useFocusQuery({
    queryKey: queryKeys.unreadAnswers,
    queryFn: () => inquiryService.unreadCount().then((res) => res.data.count),
    enabled,
  }).data ?? 0;
  const { data: notices } = useFocusQuery({ queryKey: queryKeys.notices, queryFn: noticeService.list, staleTime: STALE.profile, enabled });
  const [newNotice, setNewNotice] = useState(false);
  // «봤다» 는 폰에 적힌다 — 공지를 읽고 돌아오면 목록은 그대로여도 표시는 사라져야 하므로 포커스마다 다시 본다.
  useFocusEffect(
    useCallback(() => {
      if (notices) void hasNewNotice(notices).then(setNewNotice).catch(() => {});
    }, [notices]),
  );

  // 소리 설정: 화면을 먼저 바꾸고 서버에 보낸다. 실패하면 되돌린다. 캐시 하나만 고치므로 운동 화면도 같은 값을 읽는다.
  const saveTts = async (patch: Partial<TtsPreference>, failTitle: string) => {
    if (!tts) return;
    const key = queryKeys.tts(email);
    await queryClient.cancelQueries({ queryKey: key }); // 받는 중이던 옛 값이 뒤늦게 덮지 않게
    queryClient.setQueryData<TtsPreference>(key, { ...tts, ...patch });
    try {
      const res = await preferenceService.updateTts(patch);
      queryClient.setQueryData(key, res.data);
    } catch (caught) {
      queryClient.setQueryData(key, tts);
      Alert.alert(failTitle, errorShape(caught)?.response?.data?.message ?? '잠시 후 다시 시도해주세요');
    }
  };
  const handleTtsToggle = (next: boolean) => saveTts({ ttsEnabled: next }, '소리 안내를 바꾸지 못했어요');

  // 음성 속도: 슬라이드를 놓을 때만 서버 반영(0.1 단위). 운동 화면은 다음 포커스 때 캐시에서 읽는다.
  const handleTtsSpeedCommit = (speed: number) =>
    saveTts({ ttsSpeed: Math.round(speed * 10) / 10 }, '음성 속도를 바꾸지 못했어요');

  // 슬라이더 모듈의 웹 판은 키보드를 받지 않는다 — 탭으로 닿고 화살표로 0.1 씩 바꾸게 한다.
  const sliderKeys = Platform.OS === 'web' && tts ? {
    tabIndex: 0 as const,
    'aria-valuemin': 0.5,
    'aria-valuemax': 2,
    'aria-valuenow': tts.ttsSpeed,
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      const step = { ArrowRight: 0.1, ArrowUp: 0.1, ArrowLeft: -0.1, ArrowDown: -0.1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = Math.min(2, Math.max(0.5, tts.ttsSpeed + step));
      if (next !== tts.ttsSpeed) void handleTtsSpeedCommit(next);
    },
  } : {};

  const level = profile?.workoutLevel ? LEVEL_MAP[profile.workoutLevel] : null;
  const persona = profile?.selectedPersona ? PERSONA_MAP[profile.selectedPersona] : null;

  // 누른 항목 하나만 고치는 화면으로 간다 — 저장하면 여기로 돌아온다.
  const editField = (field: 'level' | 'height' | 'weight' | 'persona') =>
    router.push(`/(onboarding)?edit=1&field=${field}`);

  const handleLogout = () => {
    Alert.alert('로그아웃', '이 기기에서 로그아웃할까요?', [
      { text: '취소', style: 'cancel' },
      {
        text: '로그아웃',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  // 이용 기록 수집(선택 동의, #1452). 스위치는 답이 온 뒤에 바뀐다 — 끄면 서버의 기록도 지워지므로 «껐다» 고 먼저 보이지 않게.
  const [usageSaving, setUsageSaving] = useState(false);
  const [usageFailed, setUsageFailed] = useState(false);
  const handleUsageToggle = async (next: boolean) => {
    setUsageSaving(true);
    setUsageFailed(false);
    try {
      await setUsageConsent(next);
    } catch {
      setUsageFailed(true);
    } finally {
      setUsageSaving(false);
    }
  };

  const hasHealthInfo = profile != null && (profile.height != null || profile.weight != null || profile.workoutLevel != null);

  const [healthWithdrawn, setHealthWithdrawn] = useState(false);
  const handleWithdrawHealth = () => {
    Alert.alert(
      '건강정보 동의 거두기',
      '키, 몸무게, 운동 수준과 지난 운동의 칼로리를 지워요. 지운 값은 되돌릴 수 없어요.\n\n'
        + '운동 횟수와 싱크로율 기록은 남고, 운동도 계속할 수 있어요. 앞으로 칼로리는 계산하지 않아요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '동의 거두기',
          style: 'destructive',
          onPress: async () => {
            try {
              await consentService.withdrawHealthInfo();
              queryClient.setQueryData<typeof profile>(queryKeys.onboarding(email), (p) => (p ? { ...p, height: null, weight: null, workoutLevel: null } : p));
              setHealthWithdrawn(true);
              // 리포트·활동의 칼로리와 추천도 바뀌었다 — 받아 둔 것을 모두 낡은 것으로 표시한다.
              void queryClient.invalidateQueries();
            } catch (caught) {
              const e = errorShape(caught);
              Alert.alert('동의를 거두지 못했어요', e?.response?.data?.message ?? '잠시 후 다시 시도해주세요');
            }
          },
        },
      ],
    );
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      '회원 탈퇴',
      '탈퇴하면 계정과 운동 기록, 리포트, 목표, 작성한 모임 글이 모두 삭제되고 되돌릴 수 없어요.\n\n'
        + '모임의 그룹장이라면 다른 멤버에게 그룹장을 넘긴 뒤에 탈퇴할 수 있어요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '탈퇴하기',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteAccount();
              router.replace('/(auth)/login');
            } catch (caught) {
              const e = errorShape(caught);
              // 서버 메시지가 그대로 사용자 문구다 — 운동 중이면 «운동을 마친 뒤», 그룹장이면 «양도한 뒤» 안내가 온다.
              Alert.alert(
                '탈퇴할 수 없어요',
                e?.response?.data?.message ?? '잠시 후 다시 시도해주세요',
              );
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* 헤더 */}
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <ChevronLeft size={20} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
          <Text style={styles.title}>마이페이지</Text>
          <View style={{ width: 20 }} />
        </View>

        {/* 프로필 카드 */}
        <Card style={styles.profileCard}>
          <View style={styles.avatar}>
            <Dumbbell size={26} color={COLORS.decor} strokeWidth={2} />
          </View>
          <View>
            <Text style={styles.email}>{profile?.username || user?.email || ''}</Text>
            <Text style={styles.memberLabel}>{user?.email || 'Shadowpose 회원'}</Text>
          </View>
        </Card>
        {profileQuery.failed && !profile && (
          <LoadError
            message="내 운동 설정을 불러오지 못했어요. 네트워크를 확인해주세요."
            onRetry={profileQuery.reload}
          />
        )}

        {/* 페르소나 설정 */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>페르소나 설정</Text>
          <Text style={styles.sectionHint}>눌러서 수정</Text>
        </View>

        <InfoCard
          Icon={Dumbbell}
          label="운동 수준"
          title={level?.label ?? unset}
          desc={level?.desc}
          onPress={() => editField('level')}
        />
        <InfoCard
          Icon={Ruler}
          label="키"
          title={profile?.height != null ? `${profile.height}cm` : unset}
          onPress={() => editField('height')}
        />
        <InfoCard
          Icon={Weight}
          label="현재 몸무게"
          title={profile?.weight != null ? `${profile.weight}kg` : unset}
          onPress={() => editField('weight')}
        />
        <InfoCard
          Icon={persona?.Icon ?? UserCog}
          label="트레이너 페르소나"
          title={persona ? persona.label : unset}
          desc={persona?.desc}
          onPress={() => editField('persona')}
        />

        {/* 소리 안내 — 운동 화면의 비프음(utils/beep.ts)과 음성 안내(utils/speech.ts)를 함께 켜고 끈다.
            서버 필드 이름은 ttsEnabled·ttsSpeed 그대로 쓴다(API·DB 변경 없음). 속도는 음성에만 걸린다(비프음은 길이가 고정). */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>소리 안내</Text>
          <View />
        </View>

        {ttsQuery.failed && !tts && <LoadError message="소리 설정을 불러오지 못했어요." onRetry={ttsQuery.reload} />}
        <Card style={styles.ttsCard}>
          <View style={styles.ttsRow}>
            <View style={styles.ttsLabelRow}>
              <Volume2 size={18} color={COLORS.decor} strokeWidth={2} />
              <View>
                <Text style={styles.ttsTitle}>음성 · 효과음 안내</Text>
                <Text style={styles.ttsDesc}>운동 중 횟수와 자세 교정을 소리와 음성으로 알려요</Text>
              </View>
            </View>
            {/* 값을 모르는 채 켜짐·꺼짐 중 하나로 보이지 않게, 받은 뒤에만 그린다 */}
            {tts && (
              <Switch
                accessibilityLabel="음성 · 효과음 안내"
                value={tts.ttsEnabled}
                onValueChange={handleTtsToggle}
                trackColor={{ false: COLORS.surfaceLight, true: COLORS.selected }}
                thumbColor={COLORS.text}
              />
            )}
          </View>

          {tts?.ttsEnabled && (
            <View style={styles.ttsSpeedRow}>
              <View style={styles.ttsSpeedLabelRow}>
                <Text style={styles.ttsSpeedLabel}>음성 속도</Text>
                <Text style={styles.ttsSpeedValue}>{tts.ttsSpeed.toFixed(1)}x</Text>
              </View>
              <Slider
                {...sliderKeys}
                style={styles.ttsSlider}
                accessibilityLabel="음성 속도"
                minimumValue={0.5}
                maximumValue={2.0}
                step={0.1}
                value={tts.ttsSpeed}
                onSlidingComplete={handleTtsSpeedCommit}
                minimumTrackTintColor={COLORS.progress}
                maximumTrackTintColor={COLORS.surfaceLight}
                thumbTintColor={COLORS.action}
              />
              <View style={styles.ttsSpeedScale}>
                <Text style={styles.ttsSpeedScaleText}>0.5x</Text>
                <Text style={styles.ttsSpeedScaleText}>2.0x</Text>
              </View>
            </View>
          )}
        </Card>

        {/* 이용 기록 수집 — 서버에서 동의 여부를 받기 전에는 그리지 않는다 */}
        {usageAgreed != null && (
          <>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>이용 기록</Text>
              <View />
            </View>
            <Card style={styles.ttsCard}>
              <View style={styles.ttsRow}>
                <View style={[styles.ttsLabelRow, styles.usageLabel]}>
                  <View style={styles.usageLabel}>
                    <Text style={styles.ttsTitle}>이용 기록 수집</Text>
                    <Text style={styles.ttsDesc}>
                      운동 화면에서 어느 단계까지 했는지 기록해 시작 과정을 고치는 데만 써요. 끄면 지금까지 모은 기록을 지우고, 운동은 똑같이 할 수 있어요.{GA4_ENABLED ? GA4_NOTICE : ''}
                    </Text>
                  </View>
                </View>
                <Switch
                  accessibilityLabel="이용 기록 수집"
                  value={usageAgreed}
                  disabled={usageSaving}
                  onValueChange={handleUsageToggle}
                  trackColor={{ false: COLORS.surfaceLight, true: COLORS.selected }}
                  thumbColor={COLORS.text}
                />
              </View>
            </Card>
            {usageFailed && (
              <Text style={styles.withdrawn} accessibilityLiveRegion="polite">
                설정을 바꾸지 못했어요. 잠시 후 다시 시도해주세요.
              </Text>
            )}
          </>
        )}

        {/* 고객 지원 — 공지·문의·건강 안내·약관. 스토어 심사와 처리방침이 앱 안에서 찾을 수 있기를 요구한다. */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>고객 지원</Text>
          <View />
        </View>
        {([
          { Icon: Megaphone, label: '공지사항', badge: newNotice ? '새 공지' : undefined, onPress: () => router.push('/notices') },
          { Icon: Mail, label: '문의하기', badge: unreadAnswers > 0 ? '답변 도착' : undefined, onPress: () => router.push('/inquiry') },
          { Icon: ShieldAlert, label: '건강 관련 안내', onPress: showHealthNotice },
          // 차단은 커뮤니티 안에서만 생긴다 — 커뮤니티를 끈 빌드에는 보이지 않는다.
          ...(COMMUNITY_ENABLED ? [{ Icon: Ban, label: '차단한 사용자', onPress: () => router.push('/blocked') }] : []),
          { Icon: FileText, label: '이용약관', onPress: () => { void openLegalDocument('terms'); } },
          { Icon: FileText, label: '개인정보 처리방침', onPress: () => { void openLegalDocument('privacy'); } },
          { Icon: FileText, label: '오픈소스 라이선스', onPress: () => router.push('/licenses') },
          ...(hasHealthInfo ? [{ Icon: HeartPulse, label: '건강정보 동의 거두기', onPress: handleWithdrawHealth }] : []),
        ] as { Icon: LucideIcon; label: string; badge?: string; onPress: () => void }[]).map(({ Icon, label, badge, onPress }) => (
          <ListRow
            key={label}
            style={styles.menuItem}
            Icon={Icon}
            title={label}
            badge={badge}
            onPress={onPress}
            accessibilityLabel={badge ? `${label}, ${badge}` : label}
          />
        ))}
        {healthWithdrawn && !hasHealthInfo && (
          <Text style={styles.withdrawn} accessibilityLiveRegion="polite">
            건강정보 동의를 거뒀어요. 다시 입력하려면 위의 항목을 눌러 동의해주세요.
          </Text>
        )}

        {/* 로그아웃 */}
        <TouchableOpacity accessibilityRole="button" style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.7}>
          <LogOut size={16} color={COLORS.textSecondary} strokeWidth={2} />
          <Text style={styles.logoutText}>로그아웃</Text>
        </TouchableOpacity>

        {/* 회원 탈퇴 — 로그아웃보다 눈에 덜 띄게, 하지만 앱 안에서 찾을 수 있게 */}
        <TouchableOpacity accessibilityRole="button" style={styles.deleteBtn} onPress={handleDeleteAccount} activeOpacity={0.7}>
          <Text style={styles.deleteText}>회원 탈퇴</Text>
        </TouchableOpacity>

        <View style={{ height: 100 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function InfoCard({ Icon, label, title, desc, onPress }: {
  Icon: LucideIcon;
  label: string;
  title: string;
  desc?: string;
  onPress: () => void;
}) {
  return (
    <Card
      style={styles.infoCard}
      activeOpacity={0.7}
      onPress={onPress}
      accessibilityLabel={`${label} ${title}, 수정`}
    >
      <View style={styles.infoBody}>
        <Icon size={18} color={COLORS.decor} strokeWidth={2} />
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoTitle}>{title}</Text>
        {desc && <Text style={styles.infoDesc}>{desc}</Text>}
      </View>
      <ChevronRight size={16} color={COLORS.textMuted} strokeWidth={2} />
    </Card>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
    paddingVertical: SPACING.md,
  },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },

  profileCard: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg, marginHorizontal: SPACING.xxl, marginTop: SPACING.md, padding: SPACING.xl },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.decorSurface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarIcon: { fontSize: 24 },
  // TTS 카드
  ttsCard: { marginHorizontal: SPACING.xxl, marginBottom: SPACING.md },
  ttsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  usageLabel: { flex: 1 },
  ttsLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    flex: 1,
  },
  ttsTitle: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  ttsDesc: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },
  ttsSpeedRow: {
    marginTop: SPACING.lg,
    paddingTop: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.cardBorder,
  },
  ttsSpeedLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  ttsSpeedLabel: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, fontWeight: '600' },
  ttsSpeedValue: { fontSize: FONT_SIZE.sm, color: COLORS.text, fontWeight: '700' },
  ttsSlider: { width: '100%', height: 32 },
  ttsSpeedScale: { flexDirection: 'row', justifyContent: 'space-between' },
  ttsSpeedScaleText: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  email: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  memberLabel: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: 2 },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
    marginTop: SPACING.xxl,
    marginBottom: SPACING.md,
  },
  sectionTitle: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textSecondary },
  sectionHint: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },

  infoCard: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginHorizontal: SPACING.xxl, marginBottom: SPACING.md },
  infoBody: { flex: 1 },
  infoIcon: { marginBottom: 4 },
  infoLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted, marginBottom: 4 },
  infoTitle: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  infoDesc: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: 2 },

  menuItem: { marginHorizontal: SPACING.xxl, marginBottom: SPACING.sm },
  withdrawn: { marginHorizontal: SPACING.xxl, marginBottom: SPACING.md, fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },

  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.card,
    marginHorizontal: SPACING.xxl,
    marginTop: SPACING.xl,
    paddingVertical: SPACING.lg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  logoutText: { fontSize: FONT_SIZE.md, color: COLORS.textSecondary },
  deleteBtn: {
    alignItems: 'center',
    marginTop: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  deleteText: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textMuted,
    textDecorationLine: 'underline',
  },
});
