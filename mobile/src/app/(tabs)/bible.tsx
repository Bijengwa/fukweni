import { Card, Screen } from '@/components/screen';

export default function BibleScreen() {
  return (
    <Screen title="Bible" subtitle="Read, highlight and follow reading plans.">
      <Card title="Read" body="Many versions, in Swahili and English." />
      <Card title="Reading plans" body="Personal plans and plans from your church." />
      <Card title="Highlights and notes" body="Mark verses and keep private notes." />
    </Screen>
  );
}
