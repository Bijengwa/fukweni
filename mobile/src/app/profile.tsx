import { Card, Screen } from '@/components/screen';

export default function ProfileScreen() {
  return (
    <Screen title="Profile" subtitle="You, your churches and your settings.">
      <Card title="My profile" body="Your posts, reading plans and prayer requests." />
      <Card title="My churches" body="Churches you belong to and your attendance." />
      <Card title="Appearance" body="Light or dark mode follows your phone settings." />
    </Screen>
  );
}
