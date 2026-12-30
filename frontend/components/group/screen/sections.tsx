// 모임 상세 화면(app/group/[id].tsx)의 섹션 — 모임 카드(초대 코드), 멤버 줄, 출석 캘린더.
// 화면 파일이 600줄을 넘어 나눴다(2026-12-09). 동작(재발급·그룹장 넘기기 등)은 화면이 넘겨준다.
import { View, Text, ScrollView, TouchableOpacity } from 'react-native';
import { Calendar, type CalendarProps, type DateData } from 'react-native-calendars';
import { Share2, RefreshCw, Crown, UserPlus } from '@/components/ui/icons';
import { COLORS } from '@/constants/Colors';
import Card from '@/components/ui/Card';
import type { GroupAttendanceCalendar, GroupDetail } from '@/types/social';
import { attendanceStyle } from './groupText';
import { styles } from './styles';

type Member = GroupDetail['members'][number];

/** 모임 카드 — 이름·소개·멤버 수·그룹장 배지·초대 코드(공유, 그룹장은 재발급) */
export function GroupInfoCard({ detail, memberCount, isOwner, onShare, onRegenerate }: {
  detail: GroupDetail; memberCount: number; isOwner: boolean; onShare: () => void; onRegenerate: () => void;
}) {
  return (
    <Card style={styles.infoCard}>
      <Text style={styles.groupName}>{detail.name}</Text>
      {!!detail.description && <Text style={styles.groupDesc}>{detail.description}</Text>}
      <View style={styles.badges}>
        <View style={styles.badge}><Text style={styles.badgeText}>멤버 {memberCount}명</Text></View>
        {isOwner && (
          <View style={[styles.badge, styles.badgeOwner]}>
            <Crown size={12} color={COLORS.onHighlight} strokeWidth={2.5} />
            <Text style={[styles.badgeText, styles.badgeOwnerText]}>그룹장</Text>
          </View>
        )}
      </View>
      <View style={styles.codeRow}>
        <View style={styles.codeBox}>
          <Text style={styles.codeLabel}>초대 코드</Text>
          <Text style={styles.code}>{detail.inviteCode}</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="초대 코드 공유" style={styles.codeBtn} onPress={onShare}>
          <Share2 size={16} color={COLORS.action} strokeWidth={2} />
          <Text style={styles.codeBtnText}>공유</Text>
        </TouchableOpacity>
        {isOwner && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="초대 코드 재발급" style={styles.codeBtn} onPress={onRegenerate}>
            <RefreshCw size={16} color={COLORS.textSecondary} strokeWidth={2} />
            <Text style={[styles.codeBtnText, { color: COLORS.textSecondary }]}>재발급</Text>
          </TouchableOpacity>
        )}
      </View>
    </Card>
  );
}

/** 모임 멤버 줄 — 다른 멤버를 누르면 메뉴(신고·차단, 그룹장이면 그룹장 넘기기). 끝에 «초대» */
export function MemberRow({ members, meId, blockedIds, onPressMember, onInvite }: {
  members: Member[]; meId: number | undefined;
  /** 내가 차단한 사람 — 이름 아래 «차단함» 을 붙인다(멤버 목록에서는 빠지지 않는다, 문서 40 R3) */
  blockedIds: Set<number>;
  onPressMember: (memberId: number, username: string) => void; onInvite: () => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.memberRow}>
      {members.map((m) => {
        const isMe = m.memberId === meId;
        const blocked = blockedIds.has(m.memberId);
        return (
          <TouchableOpacity
            accessibilityRole={isMe ? 'text' : 'button'}
            accessibilityLabel={`${m.username}${isMe ? ' (나)' : ''}${m.role === 'OWNER' ? ', 그룹장' : ''}${blocked ? ', 차단함' : ''}`}
            accessibilityHint={isMe ? undefined : '누르면 멤버 메뉴를 열어요'}
            key={m.memberId}
            style={styles.memberChip}
            onPress={() => onPressMember(m.memberId, m.username)}
            disabled={isMe}
            activeOpacity={0.7}
          >
            <View style={styles.memberAvatar}>
              <Text style={styles.memberAvatarText}>{m.username.slice(0, 1)}</Text>
              {m.role === 'OWNER' && (
                <View style={styles.crown}><Crown size={10} color={COLORS.onHighlight} strokeWidth={2.5} /></View>
              )}
            </View>
            <Text style={styles.memberName} numberOfLines={1}>
              {m.username}{isMe ? ' (나)' : ''}
            </Text>
            {blocked && <Text style={styles.memberBlocked}>차단함</Text>}
          </TouchableOpacity>
        );
      })}
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="친구 초대" style={styles.memberChip} onPress={onInvite} activeOpacity={0.8}>
        <View style={[styles.memberAvatar, styles.memberAvatarAdd]}>
          <UserPlus size={18} color={COLORS.action} strokeWidth={2} />
        </View>
        <Text style={[styles.memberName, { color: COLORS.action }]}>초대</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

/** 출석 캘린더 — 칸 농도 = 그날 운동한 멤버 비율(attendedCount / activeMemberCount) */
export function AttendanceCalendar({ attendance, viewYear, viewMonth, fallbackMemberCount, onMonthChange }: {
  attendance: GroupAttendanceCalendar | null; viewYear: number; viewMonth: number; fallbackMemberCount: number;
  onMonthChange: (year: number, month: number) => void;
}) {
  // 캘린더 마킹 — attendedCount / activeMemberCount
  const markedDates: NonNullable<CalendarProps['markedDates']> = {};
  if (attendance && attendance.activeMemberCount > 0) {
    for (const d of attendance.days) {
      const st = attendanceStyle(d.attendedCount / attendance.activeMemberCount);
      if (st) markedDates[d.date] = { ...st, accessibilityLabel: `${d.attendedCount}명 운동함` };
    }
  }
  return (
    <View style={styles.calendarContainer}>
      <Calendar
        monthFormat="yyyy년 M월"
        markingType="custom"
        markedDates={markedDates}
        current={`${viewYear}-${String(viewMonth).padStart(2, '0')}-01`}
        onMonthChange={(d: DateData) => onMonthChange(d.year, d.month)}
        theme={{
          calendarBackground: COLORS.card,
          textSectionTitleColor: COLORS.textSecondary,
          dayTextColor: COLORS.text,
          todayTextColor: COLORS.emphasis,
          monthTextColor: COLORS.text,
          textDisabledColor: COLORS.textMuted,
          arrowColor: COLORS.action,
          textMonthFontWeight: '700',
          textDayFontSize: 14,
          textMonthFontSize: 16,
        }}
        style={styles.calendar}
      />
      <Text style={styles.calendarHint}>
        칸이 진할수록 그날 운동한 멤버가 많아요 (전체 {attendance?.activeMemberCount ?? fallbackMemberCount}명 기준)
      </Text>
    </View>
  );
}
