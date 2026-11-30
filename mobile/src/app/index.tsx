import { Card, Screen } from '@/components/screen';

export default function HomeScreen() {
  return (
    <Screen title="Mwanzo" subtitle="Sermons and news from your churches.">
      <Card title="Sermons" body="Video, audio and written notes from churches you follow." />
      <Card title="Events and announcements" body="What is happening at your church this week." />
      <Card title="Prayer requests and testimonies" body="Pray with others and share what God has done." />
    </Screen>
  );
}
