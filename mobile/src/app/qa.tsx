import { Card, Screen } from '@/components/screen';

export default function QAScreen() {
  return (
    <Screen title="Q/A" subtitle="Ask questions about faith and get answers.">
      <Card title="Ask everyone" body="Every answer shows the person's church and tradition." />
      <Card title="Ask your church" body="Questions only your church members can see." />
      <Card title="Ask your pastor" body="Send a private question to your pastor." />
    </Screen>
  );
}
