import { router } from 'expo-router';

import { Button } from '@/components/form';
import { Card, Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';

export default function HomeScreen() {
  const { state } = useAuth();
  const name = state.status === 'signed_in' ? state.user.name?.split(' ')[0] : null;
  return (
    <Screen title={name ? `Habari, ${name}` : 'Mwanzo'} subtitle="Sermons and news from your churches.">
      {state.status === 'guest' ? <Button title="Log in" variant="secondary" onPress={() => router.push('/login')} /> : null}
      <Card title="Sermons" body="Video, audio and written notes from churches you follow." />
      <Card title="Events and announcements" body="What is happening at your church this week." />
      <Card title="Prayer requests and testimonies" body="Pray with others and share what God has done." />
    </Screen>
  );
}
