import { router } from 'expo-router';

/** Turn what was typed into a full number. Accepts 0712…, 712…, 255712… or +255712…. */
export function toFullPhone(input: string): string {
  const d = input.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d;
  if (d.startsWith('255')) return `+${d}`;
  if (d.startsWith('0')) return `+255${d.slice(1)}`;
  return `+255${d}`;
}

/** Leave the login screens and go back to where the person was. */
export function finishLogin() {
  if (router.canDismiss()) router.dismissAll();
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
