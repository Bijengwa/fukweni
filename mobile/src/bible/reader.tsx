import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useT } from '@/auth/i18n';
import { Icon, usePalette } from '@/auth/kit';
import { useTheme } from '@/hooks/use-theme';
import { BOOKS, bookOf, verseLabel } from './books';
import { chapterVerses, parseRef } from './data';
import { Credit, VERSION_NAME } from './credit';
import { effectiveVersion, useBibleData, type Highlight } from './store';

const COLOURS: Record<Highlight, { light: string; dark: string }> = {
  gold: { light: '#FCE8A6', dark: '#5C4A0F' },
  sky: { light: '#CFEAF6', dark: '#164A60' },
  rose: { light: '#F9D4DC', dark: '#5E2433' },
  green: { light: '#D3EFD8', dark: '#1B4B2A' },
};

/** Reading a chapter. Tap a verse to highlight it, write a note, copy or share it. */
export function Reader() {
  const { ref } = useLocalSearchParams<{ ref?: string }>();
  const target = parseRef(ref) ?? { code: 'JHN', chapter: 1 };
  const book = bookOf(target.code)!;
  const [chapter, setChapter] = useState(Math.min(target.chapter, book.chapters));
  const [code, setCode] = useState(target.code);
  const p = usePalette();
  const theme = useTheme();
  const dark = theme.background === '#07171D';
  const { lang } = useT();
  const router = useRouter();
  const { data, setHighlight, setNote, markRead, unmarkRead, setLast, setVersion } = useBibleData();
  const version = effectiveVersion(data, lang);
  const [picked, setPicked] = useState<number | null>(target.verse ?? null);
  const [noteText, setNoteText] = useState('');
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState('');
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const ys = useRef<Record<number, number>>({});
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const b = bookOf(code)!;
  const verses = chapterVerses(code, chapter, version);
  const chapterKey = `${code}.${chapter}`;
  const isRead = !!data.read[chapterKey];

  useEffect(() => {
    void setLast(code, chapter);
    const v = target.verse;
    if (v && code === target.code && chapter === target.chapter) setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, (ys.current[v] ?? 0) - 120), animated: true }), 300);
    else scroll.current?.scrollTo({ y: 0, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, chapter]);

  function move(delta: number) {
    setPicked(null);
    setEditing(false);
    const idx = BOOKS.findIndex((x) => x.code === code);
    if (delta > 0) {
      if (chapter < b.chapters) setChapter(chapter + 1);
      else if (idx < BOOKS.length - 1) { setCode(BOOKS[idx + 1]!.code); setChapter(1); }
    } else if (chapter > 1) setChapter(chapter - 1);
    else if (idx > 0) { const pb = BOOKS[idx - 1]!; setCode(pb.code); setChapter(pb.chapters); }
  }

  const vref = (v: number) => `${code}.${chapter}.${v}`;
  const pickVerse = (v: number) => {
    setMsg('');
    setEditing(false);
    setPicked(picked === v ? null : v);
    setNoteText(data.notes[vref(v)] ?? '');
  };
  const label = (v: number) => verseLabel(vref(v), lang);
  const textOf = (v: number) => `“${verses[v - 1]}” — ${label(v)} (${VERSION_NAME[version].short === 'Neno' ? 'Neno' : 'KJV'})`;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 6 }}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/bible'))} accessibilityRole="button" accessibilityLabel={L('Back', 'Rudi')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="back" color={p.text} />
          </Pressable>
          <Text accessibilityRole="header" style={{ flex: 1, fontSize: 18, fontWeight: '800', color: p.text }}>{b[lang]} {chapter}</Text>
          <Pressable onPress={() => void setVersion(version === 'kjv' ? 'onmm' : 'kjv')} accessibilityRole="button" accessibilityLabel={L(`Bible: ${VERSION_NAME[version].en}. Tap to change.`, `Biblia: ${VERSION_NAME[version].sw}. Gusa kubadilisha.`)} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1.5, borderColor: p.teal, justifyContent: 'center', marginRight: 6 }}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: p.tealInk }}>{VERSION_NAME[version].short}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 14, paddingBottom: 40, gap: 4 }}>
        {verses.map((text, i) => {
          const v = i + 1;
          if (!text) return null; // a verse some translations leave out
          const colour = data.highlights[vref(v)];
          const on = picked === v;
          return (
            <Pressable key={v} onLayout={(e) => (ys.current[v] = e.nativeEvent.layout.y)} onPress={() => pickVerse(v)} accessibilityRole="button" accessibilityLabel={`${label(v)}. ${text}`} style={{ borderRadius: 8, paddingHorizontal: 6, paddingVertical: 3, backgroundColor: colour ? COLOURS[colour][dark ? 'dark' : 'light'] : 'transparent', borderWidth: on ? 1.5 : 0, borderColor: p.teal }}>
              <Text style={{ fontSize: 19, lineHeight: 30, color: p.text, fontFamily: 'serif' }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: p.tealInk }}>{v} </Text>
                {text}
                {data.notes[vref(v)] ? <Text style={{ color: p.tealInk }}>  ✎</Text> : null}
              </Text>
            </Pressable>
          );
        })}
        <View style={{ marginTop: 12, paddingHorizontal: 6 }}><Credit version={version} lang={lang} /></View>
        <View style={{ marginTop: 16, gap: 10 }}>
          <Pressable onPress={() => (isRead ? unmarkRead(chapterKey) : markRead(chapterKey))} accessibilityRole="button" style={{ minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: isRead ? p.successBg : p.teal }}>
            <Text style={{ fontWeight: '800', color: isRead ? p.success : p.onTeal }}>{isRead ? `✓ ${L('Marked as read', 'Imewekwa kuwa imesomwa')}` : L('Mark chapter as read', 'Weka sura kuwa imesomwa')}</Text>
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {[-1, 1].map((d) => (
              <Pressable key={d} onPress={() => move(d)} accessibilityRole="button" style={{ flex: 1, minHeight: 46, borderRadius: 23, borderWidth: 1.5, borderColor: p.line, alignItems: 'center', justifyContent: 'center', backgroundColor: p.card }}>
                <Text style={{ fontWeight: '700', color: p.tealInk }}>{d < 0 ? `‹ ${L('Previous', 'Iliyopita')}` : `${L('Next', 'Inayofuata')} ›`}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>
      {picked ? (
        <SafeAreaView edges={['bottom']} style={{ backgroundColor: p.card, borderTopWidth: 1, borderTopColor: p.line }}>
          <View style={{ padding: 12, gap: 10 }}>
            <Text style={{ fontWeight: '800', color: p.text }}>{label(picked)}</Text>
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
              {(Object.keys(COLOURS) as Highlight[]).map((c) => (
                <Pressable key={c} onPress={() => setHighlight(vref(picked), data.highlights[vref(picked)] === c ? null : c)} accessibilityRole="button" accessibilityLabel={`${L('Highlight', 'Alama')} ${c}`} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: COLOURS[c][dark ? 'dark' : 'light'], borderWidth: data.highlights[vref(picked)] === c ? 3 : 1, borderColor: data.highlights[vref(picked)] === c ? p.teal : p.line }} />
              ))}
              <View style={{ flex: 1 }} />
              <Pressable onPress={async () => { await Clipboard.setStringAsync(textOf(picked)); setMsg(L('Copied', 'Imenakiliwa')); }} accessibilityRole="button" style={{ minHeight: 40, paddingHorizontal: 7, justifyContent: 'center' }}><Text style={{ fontWeight: '700', color: p.tealInk }}>{L('Copy', 'Nakili')}</Text></Pressable>
              <Pressable onPress={() => void Share.share({ message: `${textOf(picked)}\n\nFukweni · fukweni.com` })} accessibilityRole="button" style={{ minHeight: 40, paddingHorizontal: 7, justifyContent: 'center' }}><Text style={{ fontWeight: '700', color: p.tealInk }}>{L('Share', 'Shiriki')}</Text></Pressable>
              <Pressable onPress={() => setEditing(!editing)} accessibilityRole="button" style={{ minHeight: 40, paddingHorizontal: 7, justifyContent: 'center' }}><Text style={{ fontWeight: '700', color: p.tealInk }}>{L('Note', 'Maelezo')}</Text></Pressable>
            </View>
            {editing ? (
              <View style={{ gap: 8 }}>
                <TextInput accessibilityLabel={L('Your private note', 'Maelezo yako binafsi')} multiline value={noteText} onChangeText={setNoteText} placeholder={L('Your private note…', 'Maelezo yako binafsi…')} placeholderTextColor={p.text2} maxLength={1000} style={{ minHeight: 64, borderWidth: 1.5, borderColor: p.line, borderRadius: 12, padding: 10, color: p.text, fontSize: 15 }} />
                <Pressable onPress={async () => { await setNote(vref(picked), noteText); setEditing(false); setMsg(L('Saved', 'Imehifadhiwa')); }} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 22, backgroundColor: p.teal, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontWeight: '800', color: p.onTeal }}>{L('Save note', 'Hifadhi')}</Text></Pressable>
              </View>
            ) : null}
            {msg ? <Text style={{ color: p.text2, fontSize: 13 }}>{msg}</Text> : null}
          </View>
        </SafeAreaView>
      ) : null}
    </View>
  );
}
