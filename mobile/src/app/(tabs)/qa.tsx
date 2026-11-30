import { Button } from '@/components/form';
import { Card, Screen } from '@/components/screen';
import { useRequireLogin } from '@/lib/auth';

export default function QAScreen() {
  const requireLogin = useRequireLogin();
  return (
    <Screen title="Q/A" subtitle="Ask questions about faith and get answers.">
      <Button
        title="Ask a question"
        onPress={() => {
          if (requireLogin()) {
            // TODO: open the ask screen when Q/A is built.
          }
        }}
      />
      <Card title="Ask everyone" body="Every answer shows the person's church and tradition." />
      <Card title="Ask your church" body="Questions only your church members can see." />
      <Card title="Ask your pastor" body="Send a private question to your pastor." />
    </Screen>
  );
}
