import { Card, Screen } from '@/components/screen';

export default function ChurchesScreen() {
  return (
    <Screen title="Churches" subtitle="Find a church near you.">
      <Card title="Near you" body="Churches close to you, as a list or on a map." />
      <Card title="Service times" body="See when each church meets." />
      <Card title="Filter by faith" body="Pentecostal, Sabbath, Catholic and more." />
    </Screen>
  );
}
