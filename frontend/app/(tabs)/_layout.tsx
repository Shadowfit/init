import { Tabs } from 'expo-router';
import { Platform, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, BarChart3, CirclePlay, Users, User, type LucideIcon } from '@/components/ui/icons';
import { COLORS, FONT_SIZE } from '@/constants/Colors';
import { COMMUNITY_ENABLED } from '@/constants/features';
import { useWorkoutUiStore } from '@/stores/workoutUiStore';

function TabIcon({ Icon, color }: { Icon: LucideIcon; color: ColorValue }) {
  return <Icon size={22} color={color} strokeWidth={2} />;
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const immersive = useWorkoutUiStore((s) => s.immersive);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.selected,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarStyle: {
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
          // 웹은 한글 글꼴 줄 높이가 커서 60 이면 탭 글자 칸이 9px 로 눌려 아래가 잘린다 — 웹만 6px 더 준다
          height: (Platform.OS === 'web' ? 66 : 60) + insets.bottom,
          paddingBottom: 8 + insets.bottom,
          paddingTop: 4,
          ...(immersive && { display: 'none' as const }),
        },
        tabBarLabelStyle: {
          fontSize: FONT_SIZE.xs,
          fontWeight: '600',
          ...(Platform.OS === 'web' && { lineHeight: 14 }),
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          tabBarButtonTestID: 'tab-home',
          title: '홈',
          tabBarIcon: ({ color }) => <TabIcon Icon={Home} color={color} />,
        }}
      />
      <Tabs.Screen
        name="activity"
        options={{
          tabBarButtonTestID: 'tab-activity',
          title: '활동',
          tabBarIcon: ({ color }) => <TabIcon Icon={BarChart3} color={color} />,
        }}
      />
      <Tabs.Screen
        name="exercise"
        options={{
          tabBarButtonTestID: 'tab-exercise',
          title: '운동',
          tabBarIcon: ({ color }) => <TabIcon Icon={CirclePlay} color={color} />,
        }}
      />
      <Tabs.Screen
        name="groups"
        options={{
          tabBarButtonTestID: 'tab-groups',
          // 커뮤니티를 끄면 탭바에서 뺀다(constants/features.ts). 라우트는 groups.tsx 가 막는다.
          href: COMMUNITY_ENABLED ? undefined : null,
          title: '모임',
          tabBarIcon: ({ color }) => <TabIcon Icon={Users} color={color} />,
        }}
      />
      <Tabs.Screen
        name="mypage"
        options={{
          tabBarButtonTestID: 'tab-mypage',
          title: '마이',
          tabBarIcon: ({ color }) => <TabIcon Icon={User} color={color} />,
        }}
      />
    </Tabs>
  );
}
