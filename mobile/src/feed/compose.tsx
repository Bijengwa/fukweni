import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { api, errorText, uploadStatus } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { AuthShell, Box, Note, Primary, Title, usePalette } from '@/auth/kit';
import { parseVerse, verseLabel } from '@/bible/books';
import { MAX_ITEMS, MediaTray, useAttachments } from './compose-media';

type Lang = 'en' | 'sw';
type KindDef = { key: string; en: string; sw: string; hint: [string, string]; placeholder: [string, string]; verses: string[] };

// Kinds a person can post, each with a short line that says what it is for and a few fitting verses to offer.
const PERSON: KindDef[] = [
  { key: 'text', en: 'Post', sw: 'Chapisho', hint: ['Share a word, a photo, a video or a song', 'Shiriki neno, picha, video au wimbo'], placeholder: ['What is on your heart?', 'Nini kiko moyoni mwako?'], verses: ['JHN.3.16', 'PSA.23.1', 'PHP.4.13'] },
  { key: 'testimony', en: 'Testimony', sw: 'Ushuhuda', hint: ['Share what God has done in your life', 'Shiriki alichokutendea Mungu maishani mwako'], placeholder: ['Share a word, testimony or prayer…', 'Shiriki neno, ushuhuda au ombi…'], verses: ['PSA.103.2', 'ROM.8.28', 'PSA.118.23'] },
  { key: 'prayer_request', en: 'Prayer request', sw: 'Ombi la maombi', hint: ['Ask others to pray with you', 'Waombe wengine waombe pamoja nawe'], placeholder: ['What should we pray for?', 'Tukuombee nini?'], verses: ['PHP.4.6', 'MAT.7.7', 'JAS.5.16'] },
  { key: 'devotion', en: 'Devotion', sw: 'Tafakari', hint: ['A short reflection on a verse', 'Tafakari fupi juu ya mstari'], placeholder: ['What did the Word teach you today?', 'Neno limekufundisha nini leo?'], verses: ['PSA.119.105', 'LAM.3.22-LAM.3.23', 'ISA.40.31'] },
];
// Kinds a church officer can post as the church (events keep their own tool under Manage).
const CHURCH: KindDef[] = [
  { key: 'announcement', en: 'Notice', sw: 'Tangazo', hint: ['News for the church and its visitors', 'Habari kwa kanisa na wageni wake'], placeholder: ['What should everyone know?', 'Kila mtu ajue nini?'], verses: ['PSA.122.1', 'HEB.10.25'] },
  { key: 'devotion', en: 'Devotion', sw: 'Tafakari', hint: ['A word for the church family', 'Neno kwa familia ya kanisa'], placeholder: ['Share a word for today…', 'Shiriki neno la leo…'], verses: ['PSA.119.105', 'ISA.40.31'] },
  { key: 'celebration', en: 'Celebration', sw: 'Shangwe', hint: ['A wedding, a baby, a milestone', 'Harusi, mtoto, hatua muhimu'], placeholder: ['What are we celebrating?', 'Tunasherehekea nini?'], verses: ['PSA.118.24', 'PSA.126.3'] },
  { key: 'condolence', en: 'Msiba', sw: 'Msiba', hint: ['Comfort for a family that lost someone', 'Faraja kwa familia iliyofiwa'], placeholder: ['Words of comfort…', 'Maneno ya faraja…'], verses: ['MAT.5.4', 'JHN.11.25', 'REV.21.4'] },
  { key: 'text', en: 'Post', sw: 'Chapisho', hint: ['Photos, videos or a short word', 'Picha, video au neno fupi'], placeholder: ['Share with the church…', 'Shiriki na kanisa…'], verses: ['JHN.3.16', 'PSA.23.1'] },
];
const MAX_VERSES = 5;

const initials = (n: string | null | undefined) => (n ?? '?').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';
const press = (extra: object) => ({ pressed }: { pressed: boolean }) => [extra, { transform: [{ scale: pressed ? 0.97 : 1 }] }];

/** The word being typed at the cursor, when it is a @mention or #tag. */
function tokenAt(text: string, cursor: number): { start: number; word: string } | null {
  const m = /(^|\s)([@#][\p{L}\p{N}_.-]{1,30})$/u.exec(text.slice(0, cursor));
  return m ? { start: cursor - m[2]!.length, word: m[2]! } : null;
}

/** Write a post. For people aged 18 and over; younger users can read, say Amen and comment. */
export function ComposeScreen() {
  const p = usePalette();
  const { lang } = useT();
  const router = useRouter();
  const { me, loading } = useAuth();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const [server, setServer] = useState<{ enabled: boolean; direct: boolean }>({ enabled: false, direct: false });
  const [churches, setChurches] = useState<{ id: string; name: string }[]>([]);
  const [asUnit, setAsUnit] = useState<string | null>(null);
  const [kind, setKind] = useState('text');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [cursor, setCursor] = useState(0);
  const [verses, setVerses] = useState<string[]>([]);
  const [verseText, setVerseText] = useState('');
  const [verseOpen, setVerseOpen] = useState(false);
  const [verseError, setVerseError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const files = useAttachments(server.direct, L);

  useEffect(() => {
    if (!loading && !me) router.replace('/sign-in' as never);
  }, [loading, me, router]);

  // File buttons show only when the server has uploads on; video and sound need direct uploads (R2).
  useEffect(() => {
    uploadStatus().then((r) => setServer({ enabled: r.enabled, direct: !!r.direct })).catch(() => undefined);
    api<{ churches: { id: string; name: string }[] }>('/v1/me/post-as').then((r) => setChurches(r.churches)).catch(() => undefined);
  }, []);

  const kinds = asUnit ? CHURCH : PERSON;
  const def = kinds.find((k) => k.key === kind) ?? kinds[0]!;
  const church = churches.find((c) => c.id === asUnit);

  function postAs(id: string | null) {
    setAsUnit(id);
    const list = id ? CHURCH : PERSON;
    if (!list.some((k) => k.key === kind)) setKind(list[0]!.key);
  }

  // @mention and #tag suggestions for the word at the cursor.
  const token = tokenAt(body, cursor);
  const [found, setFound] = useState<{ label: string; sub?: string; insert: string }[]>([]);
  const ask = useRef(0);
  const tokenWord = token?.word ?? '';
  useEffect(() => {
    const n = ++ask.current;
    const word = tokenWord;
    const t = setTimeout(() => {
      if (!word || word.length < 2) return setFound([]);
      const q = encodeURIComponent(word.slice(1));
      const req = word[0] === '@'
        ? api<{ people: { username: string; name: string | null }[] }>(`/v1/mentions/suggest?q=${q}`).then((r) => r.people.map((x) => ({ label: `@${x.username}`, sub: x.name ?? undefined, insert: `@${x.username}` })))
        : api<{ tags: { tag: string; posts: number }[] }>(`/v1/hashtags/suggest?q=${q}`, { auth: false }).then((r) => r.tags.map((x) => ({ label: `#${x.tag}`, sub: L(`${x.posts} posts`, `machapisho ${x.posts}`), insert: `#${x.tag}` })));
      req.then((list) => n === ask.current && setFound(list)).catch(() => n === ask.current && setFound([]));
    }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenWord]);

  function pick(insert: string) {
    if (!token) return;
    const next = `${body.slice(0, token.start)}${insert} ${body.slice(cursor)}`;
    setBody(next);
    setCursor(token.start + insert.length + 1);
    setFound([]);
  }

  function toggleVerse(v: string) {
    setVerses((old) => (old.includes(v) ? old.filter((x) => x !== v) : old.length >= MAX_VERSES ? old : [...old, v]));
  }

  function addTypedVerse() {
    const v = parseVerse(verseText);
    if (!v) return setVerseError(L('Write it like John 3:16 or Zaburi 23:1-3.', 'Andika kama Yohana 3:16 au Zaburi 23:1-3.'));
    if (verses.length >= MAX_VERSES && !verses.includes(v)) return setVerseError(L(`Up to ${MAX_VERSES} verses.`, `Hadi mistari ${MAX_VERSES}.`));
    setVerses((old) => (old.includes(v) ? old : [...old, v]));
    setVerseText('');
    setVerseError('');
    setVerseOpen(false);
  }

  async function submit() {
    const wait = files.blocker();
    if (wait) return setError(wait);
    if (body.trim().length < 2 && files.readyIds.length === 0) return setError(L('Write a few words or add a photo, video or sound.', 'Andika maneno machache au weka picha, video au sauti.'));
    setBusy(true);
    setError('');
    try {
      await api('/v1/posts', {
        body: { kind, asUnitId: asUnit ?? undefined, title: title.trim() || undefined, body: body.trim(), verses, mediaIds: files.readyIds },
      });
      files.markPosted();
      router.back();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  if (!me) return null;
  const offered = [...verses, ...def.verses.filter((v) => !verses.includes(v))];
  const chip = (on: boolean) => ({ minHeight: 34, paddingHorizontal: 13, borderRadius: 17, borderWidth: 1, borderColor: on ? p.teal : p.line, backgroundColor: on ? p.teal : p.card, justifyContent: 'center' as const });

  return (
    <AuthShell onBack={() => router.back()}>
      <Title>{L('New post', 'Chapisho jipya')}</Title>

      {churches.length ? (
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: p.text2 }}>{L('Post as', 'Chapisha kama')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[{ id: null as string | null, name: me.name ?? L('You', 'Wewe'), sub: L('Personal account', 'Akaunti binafsi'), round: true },
              ...churches.map((c) => ({ id: c.id as string | null, name: c.name, sub: L('Church page', 'Ukurasa wa kanisa'), round: false }))].map((o) => {
              const on = o.id === asUnit;
              return (
                <Pressable key={o.id ?? 'me'} onPress={() => postAs(o.id)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${L('Post as', 'Chapisha kama')} ${o.name}`}
                  style={press({ flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 14, borderWidth: 2, borderColor: on ? p.teal : p.line, backgroundColor: on ? p.tealSoft : p.card })}>
                  <View style={{ width: 34, height: 34, borderRadius: o.round ? 17 : 9, backgroundColor: o.round ? '#8A4A0F' : p.teal, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{initials(o.name)}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={2} style={{ fontSize: 14, fontWeight: '700', color: p.text }}>{o.name}</Text>
                    <Text numberOfLines={2} style={{ fontSize: 11, color: p.text2 }}>{o.sub}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <View style={{ gap: 6 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: p.text2 }}>{L('Kind of post', 'Aina ya chapisho')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {kinds.map((k) => {
            const on = k.key === def.key;
            return (
              <Pressable key={k.key} onPress={() => setKind(k.key)} accessibilityRole="button" accessibilityState={{ selected: on }} style={press(chip(on))}>
                <Text style={{ fontWeight: '700', color: on ? p.onTeal : p.text }}>{k[lang as Lang]}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={{ fontSize: 13, color: p.text2 }}>{lang === 'sw' ? def.hint[1] : def.hint[0]}</Text>
      </View>

      {def.key === 'devotion' || def.key === 'announcement' ? (
        <Box outside label={L('Title', 'Kichwa')} optional={L('(optional)', '(si lazima)')} icon="info" maxLength={120} value={title} onChangeText={setTitle} />
      ) : null}

      <View style={{ gap: 6 }}>
        <Box
          outside
          label={L('Caption', 'Maelezo')}
          hint={L('Use #topic to tag it and @name to mention someone.', 'Tumia #mada kuweka tagi na @jina kumtaja mtu.')}
          icon="user"
          multiline
          maxLength={2000}
          value={body}
          placeholder={lang === 'sw' ? def.placeholder[1] : def.placeholder[0]}
          onChangeText={(t) => {
            // Typing at the end keeps the cursor at the end (some platforms report the new cursor a moment later).
            setCursor((c) => (c >= body.length ? t.length : Math.min(c, t.length)));
            setBody(t);
          }}
          onSelectionChange={(e) => setCursor(e.nativeEvent.selection.end)}
          style={{ minHeight: 110, textAlignVertical: 'top' }}
        />
        {token && found.length ? (
          <View accessibilityLabel={L('Suggestions', 'Mapendekezo')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {found.map((f) => (
              <Pressable key={f.insert} onPress={() => pick(f.insert)} accessibilityRole="button" style={press({ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: p.tealSoft, flexDirection: 'row', alignItems: 'center', gap: 6 })}>
                <Text style={{ fontWeight: '700', color: p.tealInk }}>{f.label}</Text>
                {f.sub ? <Text numberOfLines={1} style={{ fontSize: 12, color: p.text2, maxWidth: 140 }}>{f.sub}</Text> : null}
              </Pressable>
            ))}
          </View>
        ) : null}
        <Text style={{ alignSelf: 'flex-end', fontSize: 12, color: p.text2, fontVariant: ['tabular-nums'] }}>{body.length}/2000</Text>
      </View>

      {server.enabled ? (
        <View style={{ gap: 8 }}>
          <MediaTray items={files.items} onRetry={files.retry} onRemove={files.remove} onMove={files.move} L={L} />
          {files.items.some((x) => x.state === 'failed') ? <Note>{files.items.find((x) => x.state === 'failed')?.error ?? ''}</Note> : null}
          {files.items.length < MAX_ITEMS ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => void files.pickPhotosAndVideos()} accessibilityRole="button" style={press({ flex: 1, minHeight: 48, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.text2, alignItems: 'center', justifyContent: 'center' })}>
                <Text style={{ color: p.text, fontWeight: '700' }}>+ {server.direct ? L('Photo / video', 'Picha / video') : L('Photo', 'Picha')}</Text>
              </Pressable>
              {server.direct ? (
                <Pressable onPress={() => void files.pickSound()} accessibilityRole="button" style={press({ flex: 1, minHeight: 48, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.text2, alignItems: 'center', justifyContent: 'center' })}>
                  <Text style={{ color: p.text, fontWeight: '700' }}>+ {L('Audio', 'Sauti')}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          <Text style={{ color: p.text2, fontSize: 12, fontVariant: ['tabular-nums'] }}>
            {files.items.length}/{MAX_ITEMS} · {server.direct
              ? L('Photos up to 8 MB, videos 50 MB, sound 25 MB. Every file is checked for safety.', 'Picha hadi MB 8, video MB 50, sauti MB 25. Kila faili hukaguliwa kwa usalama.')
              : L('Photos up to 8 MB. Every photo is checked for safety.', 'Picha hadi MB 8. Kila picha hukaguliwa kwa usalama.')}
          </Text>
        </View>
      ) : null}

      <View style={{ gap: 8, padding: 12, borderRadius: 14, backgroundColor: p.tealSoft }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: p.tealInk }}>{L('Add a Bible verse · leads people back to the Word', 'Ongeza mstari wa Biblia · huwarudisha watu kwenye Neno')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {offered.map((v) => {
            const on = verses.includes(v);
            return (
              <Pressable key={v} onPress={() => toggleVerse(v)} accessibilityRole="button" accessibilityState={{ selected: on }} style={press({ minHeight: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: p.teal, backgroundColor: on ? p.teal : 'transparent', justifyContent: 'center' })}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: on ? p.onTeal : p.tealInk }}>{on ? '✓ ' : ''}{verseLabel(v, lang as Lang)}</Text>
              </Pressable>
            );
          })}
          {!verseOpen && verses.length < MAX_VERSES ? (
            <Pressable onPress={() => setVerseOpen(true)} accessibilityRole="button" style={press({ minHeight: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: p.teal, justifyContent: 'center' })}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: p.tealInk }}>+ {L('Other verse', 'Mstari mwingine')}</Text>
            </Pressable>
          ) : null}
        </View>
        {verseOpen ? (
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                autoFocus
                value={verseText}
                onChangeText={(t) => { setVerseText(t); setVerseError(''); }}
                onSubmitEditing={addTypedVerse}
                returnKeyType="done"
                placeholder={L('e.g. John 3:16', 'mf. Yohana 3:16')}
                placeholderTextColor={p.text2}
                accessibilityLabel={L('Verse', 'Mstari')}
                style={{ flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: verseError ? p.danger : p.line, backgroundColor: p.card, paddingHorizontal: 12, fontSize: 15, color: p.text }}
              />
              <Pressable onPress={addTypedVerse} accessibilityRole="button" style={press({ minHeight: 44, paddingHorizontal: 16, borderRadius: 12, backgroundColor: p.teal, justifyContent: 'center' })}>
                <Text style={{ color: p.onTeal, fontWeight: '800' }}>{L('Add', 'Ongeza')}</Text>
              </Pressable>
            </View>
            {verseError ? <Text style={{ fontSize: 12, color: p.danger }}>{verseError}</Text> : null}
          </View>
        ) : null}
      </View>

      <Text style={{ fontSize: 12, color: p.text2 }}>
        {church
          ? L(`Everyone can see this. It shows as ${church.name} on the church's page and in the feed. People you @mention are told.`, `Kila mtu anaweza kuona. Litaonekana kama ${church.name} kwenye ukurasa wa kanisa na kwenye mlisho. Unaowataja kwa @ wanaarifiwa.`)
          : L('Everyone can see this. It shows on your profile and in the feed. People you @mention are told.', 'Kila mtu anaweza kuona. Litaonekana kwenye wasifu wako na kwenye mlisho. Unaowataja kwa @ wanaarifiwa.')}
      </Text>
      <Note>{error}</Note>
      <Primary title={church ? L(`Post as ${church.name}`, `Chapisha kama ${church.name}`) : L('Post', 'Chapisha')} onPress={submit} busy={busy} />
    </AuthShell>
  );
}
