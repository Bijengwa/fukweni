import { Verify } from '@/auth/verify';

export default function VerifyPhone() {
  return <Verify channel="sms" />;
}
