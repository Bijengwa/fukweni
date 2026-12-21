import { Account } from '@/auth/account';
import { useT } from '@/auth/i18n';
import { Page } from '@/profile/settings';

export default function AccountScreen() {
  const { lang } = useT();
  return (
    <Page title={lang === 'sw' ? 'Akaunti na usalama' : 'Account and security'}>
      <Account />
    </Page>
  );
}
