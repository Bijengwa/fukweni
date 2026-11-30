import { Tabs } from 'expo-router';

import { BibleIcon, ChurchIcon, HomeIcon, ProfileIcon, QAIcon } from '@/components/tab-icons';
import { useTheme } from '@/hooks/use-theme';

const TABS = [
  { name: 'index', label: 'Mwanzo', Icon: HomeIcon },
  { name: 'bible', label: 'Bible', Icon: BibleIcon },
  { name: 'qa', label: 'Q/A', Icon: QAIcon },
  { name: 'churches', label: 'Churches', Icon: ChurchIcon },
  { name: 'profile', label: 'Profile', Icon: ProfileIcon },
] as const;

export default function AppTabs() {
  const theme = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarStyle: { backgroundColor: theme.backgroundElement, borderTopColor: theme.line },
        tabBarLabelStyle: { fontWeight: '600' },
      }}>
      {TABS.map(({ name, label, Icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{ title: label, tabBarIcon: ({ color, size }) => <Icon color={color} size={size} /> }}
        />
      ))}
    </Tabs>
  );
}
