import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { useT } from '@/auth/i18n';
import { Icon } from '@/auth/kit';
import { Page } from '@/profile/settings';
import { useTokens } from '@/profile/tokens';
import { bookOf } from './books';
import { PLANS, dayDone, dayIndex, doneDays, nextDay, planOf, type Plan } from './plans';
import { useBibleData } from './store';

const label = (key: string, lang: 'en' | 'sw') => {
  const [code, ch] = key.split('.');
  return `${bookOf(code)?.[lang] ?? code} ${ch}`;
};

/** Reading plans. Everything stays on this phone; a day is done when its chapters are marked as read. */
export function PlansScreen() {
  const t = useTokens();
  const { lang } = useT();
  const router = useRouter();
  const { data, startPlan, stopPlan } = useBibleData();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const open = (key: string) => router.push({ pathname: '/reader', params: { ref: key } } as never);
  const mine = data.plan ? planOf(data.plan.id) : undefined;

  const card = (children: React.ReactNode, key?: string) => (
    <View key={key} style={{ backgroundColor: t.surface, borderRadius: 14, borderWidth: 1, borderColor: t.line, padding: 14, gap: 8 }}>{children}</View>
  );

  const current = (plan: Plan, start: string) => {
    const done = doneDays(plan, data.read);
    const next = nextDay(plan, data.read);
    const today = Math.min(dayIndex(start), plan.days.length - 1);
    const behind = next !== null && next < today;
    return card(
      <>
        <Text style={{ fontSize: 17, fontWeight: '700', color: t.ink }}>{plan[lang]}</Text>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: t.soft, overflow: 'hidden' }}>
          <View style={{ height: 8, width: `${Math.round((done / plan.days.length) * 100)}%`, backgroundColor: t.accent }} />
        </View>
        <Text style={{ color: t.muted, fontSize: 13 }}>{L(`${done} of ${plan.days.length} days done`, `Siku ${done} kati ya ${plan.days.length} zimekamilika`)}</Text>
        {next === null ? (
          <Text style={{ color: t.accent, fontWeight: '700' }}>{L('Plan finished. Thank God!', 'Mpango umekamilika. Mungu asifiwe!')}</Text>
        ) : (
          <>
            <Text style={{ color: t.ink, fontWeight: '700' }}>{L(`Day ${next + 1}`, `Siku ya ${next + 1}`)}{behind ? ` · ${L('catch up', 'fidia')}` : ''}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {plan.days[next].map((k) => (
                <Pressable key={k} onPress={() => open(k)} accessibilityRole="button" style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 12, justifyContent: 'center', backgroundColor: data.read[k] ? t.soft : t.accent }}>
                  <Text style={{ fontWeight: '700', color: data.read[k] ? t.accent : t.onAccent }}>{label(k, lang)}</Text>
                </Pressable>
              ))}
            </View>
          </>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, paddingTop: 4 }}>
          {plan.days.map((d, i) => (
            <View key={i} style={{ width: 20, height: 20, borderRadius: 6, backgroundColor: dayDone(d, data.read) ? t.accent : t.soft, alignItems: 'center', justifyContent: 'center' }}>
              {dayDone(d, data.read) ? <Icon name="check" size={12} color="#fff" /> : null}
            </View>
          ))}
        </View>
        <Pressable onPress={() => void stopPlan()} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ color: t.muted, textDecorationLine: 'underline' }}>{L('Stop this plan', 'Acha mpango huu')}</Text>
        </Pressable>
      </>,
    );
  };

  return (
    <Page title={L('Reading plans', 'Mipango ya kusoma')}>
      {mine && data.plan ? current(mine, data.plan.start) : null}
      <Text style={{ fontSize: 12, fontWeight: '700', color: t.muted, paddingHorizontal: 4, paddingTop: 8 }}>{(mine ? L('Other plans', 'Mipango mingine') : L('Choose a plan', 'Chagua mpango')).toUpperCase()}</Text>
      {PLANS.filter((p) => p.id !== mine?.id).map((p) =>
        card(
          <>
            <Text style={{ fontSize: 16, fontWeight: '700', color: t.ink }}>{p[lang]}</Text>
            <Text style={{ color: t.muted }}>{lang === 'sw' ? p.descSw : p.descEn}</Text>
            <Pressable onPress={() => void startPlan(p.id)} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 12, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: t.onAccent, fontWeight: '700' }}>{mine ? L('Switch to this plan', 'Badili kwa mpango huu') : L('Start this plan', 'Anza mpango huu')}</Text>
            </Pressable>
          </>,
          p.id,
        ),
      )}
      <Text style={{ color: t.muted, fontSize: 12, paddingHorizontal: 4 }}>{L('Your plan and progress are kept on this phone only.', 'Mpango na maendeleo yako yanahifadhiwa kwenye simu hii tu.')}</Text>
    </Page>
  );
}
