import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useT } from '@/auth/i18n';
import { Icon, usePalette } from '@/auth/kit';
import { BOOKS, bookOf, verseLabel } from './books';
import { searchBible } from './data';
import { doneDays, planOf } from './plans';
import { Credit, VERSION_NAME } from './credit';
import { effectiveVersion, useBibleData } from './store';
import { useTheme } from '@/hooks/use-theme';

/** The Bible tab: search, continue reading, and the 66 books. */
export function BibleHome() {
  const p = usePalette();
  const theme = useTheme();
  const { lang } = useT();
  const router = useRouter();
  const { data, setVersion } = useBibleData();
  const version = effectiveVersion(data, lang);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const results = useMemo(() => (query.trim().length >= 3 ? searchBible(query, 60, version) : []), [query, version]);
  const go = (code: string, chapter: number, verse?: number) => router.push({ pathname: '/reader', params: { ref: `${code}.${chapter}${verse ? `.${verse}` : ''}` } } as never);
  const readCount = Object.keys(data.read).length;
  const lastBook = data.last ? bookOf(data.last.code) : undefined;

  const section = (title: string, ot: boolean) => (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 13, fontWeight: '800', color: p.text2, letterSpacing: 0.6, paddingHorizontal: 4 }}>{title.toUpperCase()}</Text>
      {BOOKS.filter((b) => b.ot === ot).map((b) => {
        const isOpen = open === b.code;
        return (
          <View key={b.code} style={{ backgroundColor: p.card, borderRadius: 14, borderWidth: 1, borderColor: p.line, overflow: 'hidden' }}>
            <Pressable onPress={() => (b.chapters === 1 ? go(b.code, 1) : setOpen(isOpen ? null : b.code))} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} style={{ minHeight: 48, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: p.text }}>{b[lang]}</Text>
              <Text style={{ fontSize: 12, color: p.text2 }}>{b.chapters}</Text>
              <Icon name="chevron" size={16} color={p.text2} />
            </Pressable>
            {isOpen ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12, paddingTop: 2 }}>
                {Array.from({ length: b.chapters }, (_, i) => i + 1).map((c) => {
                  const done = !!data.read[`${b.code}.${c}`];
                  return (
                    <Pressable key={c} onPress={() => go(b.code, c)} accessibilityRole="button" accessibilityLabel={`${b[lang]} ${c}`} style={{ width: 48, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? p.teal : p.tealSoft }}>
                      <Text style={{ fontWeight: '700', color: done ? p.onTeal : p.tealInk }}>{c}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ paddingHorizontal: 14, paddingBottom: 10, gap: 8 }}>
          <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '800', color: p.text, minHeight: 44, paddingTop: 10 }}>{L('Bible', 'Biblia')} <Text style={{ fontSize: 13, color: p.text2, fontWeight: '600' }}>{VERSION_NAME[version].short}</Text></Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['kjv', 'onmm'] as const).map((v) => (
              <Pressable key={v} onPress={() => void setVersion(v)} accessibilityRole="button" accessibilityState={{ selected: version === v }} style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1.5, borderColor: version === v ? p.teal : p.line, backgroundColor: version === v ? p.teal : p.card, justifyContent: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: version === v ? p.onTeal : p.text }}>{VERSION_NAME[v][lang]}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            accessibilityLabel={L('Search the Bible', 'Tafuta kwenye Biblia')}
            placeholder={L('Search words, for example “shepherd”', 'Tafuta maneno, mfano “shepherd”')}
            placeholderTextColor={p.text2}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCapitalize="none"
            style={{ minHeight: 46, borderWidth: 1.5, borderColor: p.line, borderRadius: 14, paddingHorizontal: 14, fontSize: 16, color: p.text, backgroundColor: theme.background }}
          />
        </View>
      </SafeAreaView>
      <ScrollView contentContainerStyle={{ padding: 12, gap: 16, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">
        {query.trim().length >= 3 ? (
          <View style={{ gap: 8 }}>
            <Text style={{ color: p.text2, fontSize: 13 }}>{results.length ? `${results.length}${results.length >= 60 ? '+' : ''} ${L('verses found', 'mistari imepatikana')}` : L('No verse found.', 'Hakuna mstari uliopatikana.')}</Text>
            {results.map((h) => (
              <Pressable key={`${h.code}${h.chapter}${h.verse}`} onPress={() => go(h.code, h.chapter, h.verse)} style={{ backgroundColor: p.card, borderRadius: 14, borderWidth: 1, borderColor: p.line, padding: 12, gap: 4 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: p.tealInk }}>{verseLabel(`${h.code}.${h.chapter}.${h.verse}`, lang)}</Text>
                <Text style={{ fontSize: 15, lineHeight: 22, color: p.text }}>{h.text}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <>
            {data.last && lastBook ? (
              <Pressable onPress={() => go(data.last!.code, data.last!.chapter)} accessibilityRole="button" style={{ backgroundColor: p.teal, borderRadius: 18, padding: 16, gap: 4 }}>
                <Text style={{ color: p.onTeal, opacity: 0.85, fontSize: 13, fontWeight: '700' }}>{L('Continue reading', 'Endelea kusoma')}</Text>
                <Text style={{ color: p.onTeal, fontSize: 20, fontWeight: '800' }}>{lastBook[lang]} {data.last.chapter}</Text>
              </Pressable>
            ) : (
              <Pressable onPress={() => go('JHN', 1)} accessibilityRole="button" style={{ backgroundColor: p.teal, borderRadius: 18, padding: 16, gap: 4 }}>
                <Text style={{ color: p.onTeal, opacity: 0.85, fontSize: 13, fontWeight: '700' }}>{L('Start here', 'Anza hapa')}</Text>
                <Text style={{ color: p.onTeal, fontSize: 20, fontWeight: '800' }}>{bookOf('JHN')![lang]} 1</Text>
              </Pressable>
            )}
            <Pressable onPress={() => router.push('/plans' as never)} accessibilityRole="button" style={{ backgroundColor: p.card, borderRadius: 14, borderWidth: 1, borderColor: p.line, minHeight: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: p.text }}>{L('Reading plans', 'Mipango ya kusoma')}</Text>
                <Text style={{ fontSize: 13, color: p.text2 }}>{data.plan && planOf(data.plan.id) ? `${planOf(data.plan.id)![lang]} · ${doneDays(planOf(data.plan.id)!, data.read)}/${planOf(data.plan.id)!.days.length}` : L('Read a little each day', 'Soma kidogo kila siku')}</Text>
              </View>
              <Icon name="chevron" size={16} color={p.text2} />
            </Pressable>
            <Pressable onPress={() => router.push('/quiz' as never)} accessibilityRole="button" style={{ backgroundColor: p.card, borderRadius: 14, borderWidth: 1, borderColor: p.line, minHeight: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: p.text }}>{L('Bible quiz', 'Maswali ya Biblia')}</Text>
                <Text style={{ fontSize: 13, color: p.text2 }}>{L('Which book is this verse from?', 'Mstari huu ni wa kitabu gani?')}</Text>
              </View>
              <Icon name="chevron" size={16} color={p.text2} />
            </Pressable>
            <Text style={{ color: p.text2, fontSize: 13, paddingHorizontal: 4 }}>
              {L(`${readCount} chapters read`, `Sura ${readCount} zimesomwa`)} · {Object.keys(data.highlights).length} {L('highlights', 'alama')} · {Object.keys(data.notes).length} {L('notes', 'maelezo')}
            </Text>
            {section(L('Old Testament', 'Agano la Kale'), true)}
            {section(L('New Testament', 'Agano Jipya'), false)}
            <View style={{ paddingHorizontal: 4 }}><Credit version={version} lang={lang} /></View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
