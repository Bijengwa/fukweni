import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { api, errorText } from '@/auth/api';
import { useT } from '@/auth/i18n';
import { Icon, Note, Primary, usePalette } from '@/auth/kit';
import { Badge, Sheet, SheetHeader } from './edit-fields';

// Church membership is not the same as following. A member was approved by the church; anyone can follow.
// Only an approved membership can be the main (primary) church. The backend checks this too.

export type MyChurches = {
  following: { id: string; name: string }[];
  memberships: { id: string; name: string; status: 'pending' | 'active'; is_primary?: boolean }[];
};

export function ChurchSheet({ mode, visible, onClose, data, onChanged }: { mode: 'primary' | 'memberships'; visible: boolean; onClose: () => void; data: MyChurches | null; onChanged: () => Promise<unknown> }) {
  const p = usePalette();
  const router = useRouter();
  const { lang } = useT();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const active = data?.memberships.filter((m) => m.status === 'active') ?? [];
  const pending = data?.memberships.filter((m) => m.status === 'pending') ?? [];
  const followingOnly = data?.following.filter((f) => !data.memberships.some((m) => m.id === f.id)) ?? [];

  async function choose(id: string) {
    setBusy(id);
    setError('');
    try {
      await api('/v1/me/churches/primary', { method: 'PUT', body: { unitId: id } });
      await onChanged();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const open = (id: string) => {
    onClose();
    router.push({ pathname: '/church/[id]', params: { id } } as never);
  };
  const findChurch = () => {
    onClose();
    router.navigate('/churches' as never);
  };

  const row = (key: string, name: string, right: React.ReactNode, onPress: () => void, selected?: boolean, label?: string) => (
    <Pressable key={key} onPress={onPress} accessibilityRole={mode === 'primary' ? 'radio' : 'button'} accessibilityState={{ selected: !!selected, busy: busy === key }} accessibilityLabel={label ?? name}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: selected ? p.teal : p.line, backgroundColor: selected || pressed ? p.tealSoft : p.card })}>
      <Icon name="church" size={20} color={p.tealInk} />
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, fontWeight: '600', color: p.text }}>{name}</Text>
      {right}
    </Pressable>
  );
  const heading = (text: string) => <Text style={{ fontSize: 13, fontWeight: '700', color: p.text2, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 4 }}>{text}</Text>;

  return (
    <Sheet visible={visible} onClose={onClose} label={L('Close', 'Funga')}>
      <SheetHeader icon="church" onClose={onClose}
        title={mode === 'primary' ? L('Primary church', 'Kanisa kuu') : L('Church memberships', 'Makanisa ninayoshiriki')}
        sub={mode === 'primary' ? L('Your main church is shown on your profile. Choose one of the churches you are a member of.', 'Kanisa lako kuu linaonekana kwenye wasifu wako. Chagua moja la makanisa unayoshiriki.') : L('Members are approved by the church. Following a church only shows its news in your feed.', 'Washirika wanakubaliwa na kanisa. Kufuata kanisa kunaonyesha habari zake tu.')} />
      <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
        {!data ? <Text style={{ color: p.text2 }}>{L('Loading your churches…', 'Inapakia makanisa yako…')}</Text> : null}
        {mode === 'primary' ? (
          active.length ? (
            active.map((m) => row(m.id, m.name, m.is_primary ? <Icon name="check" size={20} color={p.tealInk} /> : null, () => void choose(m.id), !!m.is_primary))
          ) : data ? (
            <Note kind="info">{L('You are not an approved member of a church yet. Ask to join your church from its page; once the leaders approve you, you can choose it here.', 'Bado hujakubaliwa kuwa mshirika wa kanisa. Omba kujiunga kupitia ukurasa wa kanisa; viongozi wakikukubali, utalichagua hapa.')}</Note>
          ) : null
        ) : (
          <>
            {active.length || pending.length ? heading(L('Member', 'Mshirika')) : null}
            {active.map((m) => row(m.id, m.name, m.is_primary ? <Badge tone="success" icon="check">{L('Primary', 'Kuu')}</Badge> : null, () => open(m.id)))}
            {pending.map((m) => row(m.id, m.name, <Badge tone="warn" icon="clock">{L('Request sent', 'Ombi limetumwa')}</Badge>, () => open(m.id)))}
            {followingOnly.length ? heading(L('Following (not a member)', 'Unafuata (si mshirika)')) : null}
            {followingOnly.map((f) => row(f.id, f.name, null, () => open(f.id)))}
            {data && !data.memberships.length && !followingOnly.length ? <Text style={{ fontSize: 15, color: p.text2 }}>{L('You have not joined or followed a church yet.', 'Bado hujajiunga wala kufuata kanisa.')}</Text> : null}
          </>
        )}
        <Note>{error}</Note>
      </ScrollView>
      <View style={{ marginTop: 8 }}>
        <Primary outline title={L('Find a church', 'Tafuta kanisa')} onPress={findChurch} />
      </View>
    </Sheet>
  );
}
