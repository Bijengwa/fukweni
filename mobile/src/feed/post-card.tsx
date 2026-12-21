import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, Share, Text, View } from 'react-native';

import { verseLabel } from '@/bible/books';
import { api, ApiError, errorText, mediaUrl } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { usePalette } from '@/auth/kit';
import { ConfirmSheet } from './confirm-sheet';
import { PostAudio, PostVideo } from './media-player';
import { RichText } from './rich-text';
import { KIND_LABEL, timeAgo, type Post } from './types';

const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';

export function PostCard({ post, onChange, detail }: { post: Post; onChange: (p: Post | null) => void; detail?: boolean }) {
  const p = usePalette();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const needSignIn = () => router.push('/sign-in');

  async function amen() {
    if (!me) return needSignIn();
    if (busy) return;
    setBusy(true);
    const next = !post.amened;
    onChange({ ...post, amened: next, amens: post.amens + (next ? 1 : -1) });
    try {
      const r = await api<{ amens: number; amened: boolean }>(`/v1/posts/${post.id}/amen`, { method: 'PUT', body: { on: next } });
      onChange({ ...post, amened: r.amened, amens: r.amens });
    } catch (err) {
      onChange(post);
      setNote(err instanceof ApiError ? err.message : errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function report() {
    if (!me) return needSignIn();
    try {
      await api('/v1/reports', { body: { type: 'post', id: post.id, reason: 'other' } });
      setNote(L('Thank you. We will review it.', 'Asante. Tutalikagua.'));
    } catch (err) {
      setNote(errorText(err));
    }
  }

  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/v1/posts/${post.id}`, { method: 'DELETE' });
      setDeleted(true);
    } catch (err) {
      setNote(errorText(err));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  // Undo works for 10 minutes; the server decides.
  async function undo() {
    try {
      await api(`/v1/posts/${post.id}/restore`, { method: 'POST' });
      setDeleted(false);
      setNote('');
    } catch {
      setNote(L('This post can no longer be brought back.', 'Chapisho hili haliwezi kurudishwa tena.'));
    }
  }

  const action = (label: string, onPress: () => void, active?: boolean, count?: number) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!active }} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: active ? p.tealInk : p.text2 }}>{label}{count ? ` · ${count}` : ''}</Text>
    </Pressable>
  );

  if (deleted) {
    return (
      <View style={{ backgroundColor: p.card, borderTopWidth: 1, borderBottomWidth: 1, borderColor: p.line, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ flex: 1, fontSize: 14, color: p.text2 }}>{note || L('Post deleted.', 'Chapisho limefutwa.')}</Text>
        <Pressable onPress={() => void undo()} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: p.tealInk }}>{L('Undo', 'Rudisha')}</Text>
        </Pressable>
        {detail ? null : <Pressable onPress={() => onChange(null)} accessibilityRole="button" accessibilityLabel={L('Dismiss', 'Funga')} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text style={{ fontSize: 14, color: p.text2 }}>{L('Dismiss', 'Funga')}</Text></Pressable>}
      </View>
    );
  }

  const open = () => !detail && router.push({ pathname: '/post/[id]', params: { id: post.id } } as never);
  const s = post.sermon;
  return (
    <View style={{ backgroundColor: p.card, borderTopWidth: 1, borderBottomWidth: 1, borderColor: p.line, paddingTop: 12, paddingHorizontal: 14, gap: 8 }}>
      <Pressable
        onPress={() => (post.unit ? router.push({ pathname: '/church/[id]', params: { id: post.unit.id } } as never) : post.author.username ? router.push({ pathname: '/people/[username]', params: { username: post.author.username } } as never) : undefined)}
        accessibilityRole="button"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
      >
        <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: p.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontWeight: '800', color: p.tealInk }}>{initials(post.author.name)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '700', color: p.text }}>{post.unit?.name ?? post.author.name}</Text>
          <Text numberOfLines={1} style={{ fontSize: 12, color: p.text2 }}>{post.author.username ? `@${post.author.username} · ` : ''}{timeAgo(post.at, lang)}</Text>
        </View>
        <Text style={{ fontSize: 11, fontWeight: '700', color: p.tealInk, backgroundColor: p.tealSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' }}>{KIND_LABEL[post.kind][lang]}</Text>
      </Pressable>
      <Pressable onPress={open} disabled={detail} style={{ gap: 6 }}>
        {post.title ? <Text style={{ fontSize: 17, fontWeight: '700', color: p.text }}>{post.title}</Text> : null}
        {post.body ? <RichText text={post.body} mentions={post.mentions ?? []} numberOfLines={detail ? undefined : 6} style={{ fontSize: 15, lineHeight: 22, color: p.text }} /> : null}
      </Pressable>
      {post.photos?.length ? (
        <Pressable onPress={open} disabled={detail} accessibilityRole="image" accessibilityLabel={L('Photos on this post', 'Picha za chapisho hili')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, borderRadius: 12, overflow: 'hidden' }}>
          {post.photos.map((ph, i) => (
            <Image key={ph.id} source={{ uri: mediaUrl(ph.url) }} resizeMode="cover" style={{ width: post.photos.length === 1 || (post.photos.length === 3 && i === 0) ? '100%' : '49.5%', aspectRatio: post.photos.length === 1 ? 4 / 3 : 1, backgroundColor: p.tealSoft }} />
          ))}
        </Pressable>
      ) : null}
      {post.media?.filter((m) => m.kind !== 'image').map((m, _, all) => {
        // Number videos and sound files separately, and only when there is more than one of that kind.
        const same = all.filter((x) => x.kind === m.kind);
        const n = same.length > 1 ? ` ${same.indexOf(m) + 1}` : '';
        return m.kind === 'video'
          ? <PostVideo key={m.id} url={m.url} label={L(`Play video${n}`, `Cheza video${n}`)} />
          : <PostAudio key={m.id} url={m.url} label={L(`Listen${n}`, `Sikiliza${n}`)} />;
      })}
      {s ? (
        <View style={{ gap: 6, borderRadius: 12, backgroundColor: p.sea1, padding: 10 }}>
          {s.preacher ? <Text style={{ fontSize: 13, color: p.text2 }}>{L('Preacher', 'Mhubiri')}: {s.preacher}</Text> : null}
          {s.summary ? <Text style={{ fontSize: 14, color: p.text }}>{s.summary}</Text> : null}
          {detail && s.keyPoints?.map((k, i) => <Text key={i} style={{ fontSize: 14, color: p.text }}>• {k.point}</Text>)}
          {detail && s.action ? <Text style={{ fontSize: 14, color: p.text }}>{L('This week', 'Wiki hii')}: {s.action}</Text> : null}
        </View>
      ) : null}
      {post.verses.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {post.verses.map((v) => (
            <Pressable key={v} onPress={() => router.push({ pathname: '/reader', params: { ref: v } } as never)} style={{ minHeight: 30, paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, borderColor: p.line, backgroundColor: p.tealSoft, justifyContent: 'center' }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: p.tealInk }}>{verseLabel(v, lang)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {note ? <Text style={{ fontSize: 13, color: p.text2 }}>{note}</Text> : null}
      <View style={{ flexDirection: 'row', marginHorizontal: -6 }}>
        {action(post.kind === 'prayer_request' ? L('Pray', 'Ombea') : 'Amen', amen, post.amened, post.amens)}
        {post.commentsOn ? action(L('Comment', 'Maoni'), open, false, post.comments) : null}
        {action(L('Share', 'Shiriki'), () => void Share.share({ message: `${post.title ? `${post.title}\n` : ''}${post.body ?? ''}\n\nFukweni · fukweni.com` }))}
        {post.canDelete ? action(L('Delete', 'Futa'), () => setAsking(true)) : action(L('Report', 'Ripoti'), report)}
      </View>
      <ConfirmSheet
        visible={asking}
        busy={busy}
        title={L('Delete this post?', 'Futa chapisho hili?')}
        body={post.mine ? L('The post and its comments will be removed. You can undo this for 10 minutes.', 'Chapisho na maoni yake yataondolewa. Unaweza kulirudisha ndani ya dakika 10.') : L("This is your church's post. It and its comments will be removed for everyone. You can undo this for 10 minutes.", 'Hili ni chapisho la kanisa lenu. Litaondolewa pamoja na maoni kwa kila mtu. Unaweza kulirudisha ndani ya dakika 10.')}
        confirmLabel={L('Delete', 'Futa')}
        cancelLabel={L('Keep it', 'Libaki')}
        onConfirm={() => void remove()}
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}
