import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useT } from '@/auth/i18n';
import { Page } from '@/profile/settings';
import { SERIF, useTokens } from '@/profile/tokens';
import { bookOf, verseLabel } from './books';
import { makeQuiz } from './quiz';
import { Credit } from './credit';
import { effectiveVersion, useBibleData } from './store';

const KEY = 'fukweni.quiz.best.v1';

/** Bible quiz. Your best score is kept on this phone only. */
export function QuizScreen() {
  const t = useTokens();
  const { lang } = useT();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const { data } = useBibleData();
  const version = effectiveVersion(data, lang);
  const [round, setRound] = useState(0);
  const qs = useMemo(() => makeQuiz(10, Math.random, version), [round, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const done = i >= qs.length;

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => setBest(Number(v) || 0)).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (done && qs.length && score > best) {
      setBest(score);
      void AsyncStorage.setItem(KEY, String(score)).catch(() => undefined);
    }
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  const again = () => { setRound((r) => r + 1); setI(0); setPicked(null); setScore(0); };

  if (!qs.length) return <Page title={L('Bible quiz', 'Maswali ya Biblia')}><Text style={{ color: t.muted, padding: 20 }}>{L('The Bible text could not be loaded.', 'Maandishi ya Biblia hayakupatikana.')}</Text></Page>;

  if (done) {
    return (
      <Page title={L('Bible quiz', 'Maswali ya Biblia')}>
        <View style={{ backgroundColor: t.surface, borderRadius: 14, borderWidth: 1, borderColor: t.line, padding: 20, gap: 8, alignItems: 'center' }}>
          <Text style={{ fontSize: 34, fontWeight: '800', color: t.accent }}>{score}/{qs.length}</Text>
          <Text style={{ color: t.ink, fontSize: 16 }}>{score >= 8 ? L('Well done!', 'Vizuri sana!') : score >= 5 ? L('Good effort. Try again.', 'Juhudi nzuri. Jaribu tena.') : L('Keep reading. Try again.', 'Endelea kusoma. Jaribu tena.')}</Text>
          <Text style={{ color: t.muted }}>{L(`Best score: ${Math.max(best, score)}`, `Alama bora: ${Math.max(best, score)}`)}</Text>
        </View>
        <Pressable onPress={again} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 12, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: t.onAccent, fontWeight: '700' }}>{L('Play again', 'Cheza tena')}</Text>
        </Pressable>
      </Page>
    );
  }

  const q = qs[i];
  return (
    <Page title={L('Bible quiz', 'Maswali ya Biblia')}>
      <Text style={{ color: t.muted, fontSize: 13 }}>{L(`Question ${i + 1} of ${qs.length}`, `Swali ${i + 1} kati ya ${qs.length}`)} · {L('Best', 'Bora')} {best}</Text>
      <View style={{ backgroundColor: t.surface, borderRadius: 14, borderWidth: 1, borderColor: t.line, padding: 16, gap: 8 }}>
        <Text style={{ color: t.muted, fontSize: 13, fontWeight: '700' }}>{L('Which book is this verse from?', 'Mstari huu ni wa kitabu gani?')}</Text>
        <Text style={{ fontFamily: SERIF, fontSize: 18, lineHeight: 27, color: t.ink }}>{q.text}</Text>
      </View>
      {q.options.map((code) => {
        const right = picked && code === q.answer;
        const wrong = picked === code && code !== q.answer;
        return (
          <Pressable key={code} disabled={!!picked} onPress={() => { setPicked(code); if (code === q.answer) setScore((s) => s + 1); }} accessibilityRole="button" style={{ minHeight: 52, borderRadius: 12, borderWidth: 1.5, borderColor: right ? t.good : wrong ? t.danger : t.line, backgroundColor: right ? t.goodBg : t.surface, paddingHorizontal: 14, justifyContent: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: t.ink }}>{bookOf(code)?.[lang]}{right ? '  ✓' : wrong ? '  ✗' : ''}</Text>
          </Pressable>
        );
      })}
      <Credit version={version} lang={lang} />
      {picked ? (
        <>
          <Text style={{ color: t.muted }}>{verseLabel(q.ref, lang)}</Text>
          <Pressable onPress={() => { setPicked(null); setI(i + 1); }} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 12, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: t.onAccent, fontWeight: '700' }}>{i + 1 === qs.length ? L('See my score', 'Ona alama yangu') : L('Next', 'Inayofuata')}</Text>
          </Pressable>
        </>
      ) : null}
    </Page>
  );
}
