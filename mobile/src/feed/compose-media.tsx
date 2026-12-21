import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { api, ApiError, errorText, uploadImage, uploadMedia, type MediaKind, type UploadHandle } from '@/auth/api';
import { usePalette } from '@/auth/kit';
import { Icon } from '@/components/icon';

type State = 'sending' | 'checking' | 'ready' | 'failed';
export type Attachment = { key: string; uri: string; kind: MediaKind; name?: string; durationS?: number; size?: number; state: State; progress: number; id?: string; error?: string };

// Same limits as the server (backend/src/uploads/inspect.ts and social/routes.ts). The server checks again.
export const MAX_ITEMS = 10;
const MAX_MB: Record<MediaKind, number> = { image: 8, video: 50, audio: 25 };
const TILE = 96;

const clock = (s?: number) => (s === undefined ? '' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
const press = (extra: object) => ({ pressed }: { pressed: boolean }) => [extra, { transform: [{ scale: pressed ? 0.97 : 1 }] }];

/**
 * Pictures, videos and sound for one post. Each file goes straight to private storage through a short-lived upload link,
 * then the server checks it (real type, size, hidden data removed, virus scan). Only files that passed can be posted.
 * `direct` false (no R2): photos only, through the older upload route, with the same checks.
 */
export function useAttachments(direct: boolean, L: (en: string, sw: string) => string) {
  const [items, setItems] = useState<Attachment[]>([]);
  const handles = useRef(new Map<string, UploadHandle>());
  const itemsRef = useRef<Attachment[]>([]);
  const posted = useRef(false);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Leaving without posting: stop anything still sending, and let the server forget files that were never used.
  useEffect(() => () => {
    if (posted.current) return;
    for (const h of handles.current.values()) h.cancel();
    for (const it of itemsRef.current) if (it.id && it.state !== 'sending') void api(`/v1/media/${it.id}`, { method: 'DELETE' }).catch(() => undefined);
  }, []);

  // A file waiting for the virus scan: ask again every few seconds until it is ready or refused.
  const checking = items.filter((x) => x.state === 'checking' && x.id).map((x) => x.id).join(',');
  useEffect(() => {
    if (!checking) return;
    const t = setInterval(() => {
      for (const id of checking.split(',')) {
        api<{ status: string; reason?: string | null }>(`/v1/uploads/${id}`)
          .then((r) => {
            if (r.status === 'ready') setItems((old) => old.map((x) => (x.id === id ? { ...x, state: 'ready' } : x)));
            else if (r.status === 'refused') setItems((old) => old.map((x) => (x.id === id ? { ...x, state: 'failed', id: undefined, error: r.reason ?? L('This file was refused.', 'Faili hili limekataliwa.') } : x)));
          })
          .catch(() => undefined);
      }
    }, 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checking]);

  const patch = (key: string, change: Partial<Attachment>) => setItems((old) => old.map((x) => (x.key === key ? { ...x, ...change } : x)));

  function send(it: Attachment) {
    if (it.size !== undefined && it.size > MAX_MB[it.kind] * 1048576) {
      patch(it.key, { state: 'failed', error: L(`Too big. The limit is ${MAX_MB[it.kind]} MB.`, `Ni kubwa mno. Kikomo ni MB ${MAX_MB[it.kind]}.`) });
      return;
    }
    patch(it.key, { state: 'sending', progress: 0, error: undefined, id: undefined });
    let last = 0;
    const onProgress = (f: number) => {
      // Update only in visible steps, so a big video does not re-render the screen hundreds of times.
      if (f - last >= 0.02 || f === 1) {
        last = f;
        patch(it.key, { progress: f });
      }
    };
    const handle: UploadHandle = direct ? uploadMedia({ uri: it.uri, kind: it.kind }, onProgress) : { promise: uploadImage(it.uri), cancel: () => undefined };
    handles.current.set(it.key, handle);
    handle.promise
      .then((u) => patch(it.key, { id: u.id, state: u.status === 'ready' ? 'ready' : 'checking', progress: 1 }))
      .catch((e) => {
        if (e instanceof ApiError && e.code === 'cancelled') return;
        patch(it.key, { state: 'failed', error: errorText(e) });
      })
      .finally(() => handles.current.delete(it.key));
  }

  function add(list: Omit<Attachment, 'key' | 'state' | 'progress'>[]) {
    const room = MAX_ITEMS - itemsRef.current.length;
    const fresh = list.slice(0, Math.max(0, room)).map((x) => ({ ...x, key: `${Date.now()}-${Math.random()}`, state: 'sending' as State, progress: 0 }));
    if (fresh.length === 0) return;
    itemsRef.current = [...itemsRef.current, ...fresh];
    setItems((old) => [...old, ...fresh]);
    for (const it of fresh) send(it);
  }

  async function pickPhotosAndVideos() {
    const room = MAX_ITEMS - itemsRef.current.length;
    if (room <= 0) return;
    if (direct) await ImagePicker.requestMediaLibraryPermissionsAsync().catch(() => undefined);
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: direct ? ['images', 'videos'] : ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: room,
      quality: 0.8,
    });
    if (r.canceled) return;
    add(r.assets.map((a) => ({
      uri: a.uri,
      kind: a.type === 'video' ? ('video' as const) : ('image' as const),
      size: a.fileSize ?? undefined,
      durationS: a.duration ? a.duration / 1000 : undefined,
      name: a.fileName ?? undefined,
    })));
  }

  async function pickSound() {
    if (MAX_ITEMS - itemsRef.current.length <= 0) return;
    const r = await DocumentPicker.getDocumentAsync({ type: ['audio/*'], multiple: true, copyToCacheDirectory: true });
    if (r.canceled) return;
    add(r.assets.map((a) => ({ uri: a.uri, kind: 'audio' as const, size: a.size, name: a.name })));
  }

  function remove(it: Attachment) {
    const h = handles.current.get(it.key);
    if (h) h.cancel();
    else if (it.id) void api(`/v1/media/${it.id}`, { method: 'DELETE' }).catch(() => undefined);
    handles.current.delete(it.key);
    setItems((old) => old.filter((x) => x.key !== it.key));
  }

  function move(it: Attachment, by: -1 | 1) {
    setItems((old) => {
      const i = old.findIndex((x) => x.key === it.key);
      const j = i + by;
      if (i < 0 || j < 0 || j >= old.length) return old;
      const next = [...old];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  }

  /** Why the post cannot go yet, or '' when every file is ready. */
  function blocker(): string {
    if (items.some((x) => x.state === 'sending')) return L('Wait until your files finish sending.', 'Subiri faili zako zimalize kutumwa.');
    if (items.some((x) => x.state === 'checking')) return L('A file is still being checked for safety. It will be ready in a moment.', 'Faili bado linakaguliwa kwa usalama. Litakuwa tayari punde.');
    if (items.some((x) => x.state === 'failed')) return L('Try the file that did not send again, or remove it.', 'Jaribu tena faili lililoshindwa, au liondoe.');
    return '';
  }

  return {
    items,
    readyIds: items.filter((x) => x.state === 'ready' && x.id).map((x) => x.id!),
    pickPhotosAndVideos,
    pickSound,
    retry: send,
    remove,
    move,
    blocker,
    markPosted: () => {
      posted.current = true;
    },
  };
}

/** The row of chosen files: preview, progress, retry, remove and move earlier or later. */
export function MediaTray({ items, onRetry, onRemove, onMove, L }: {
  items: Attachment[];
  onRetry: (it: Attachment) => void;
  onRemove: (it: Attachment) => void;
  onMove: (it: Attachment, by: -1 | 1) => void;
  L: (en: string, sw: string) => string;
}) {
  const p = usePalette();
  if (!items.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {items.map((it, i) => {
        const label = it.kind === 'video' ? L('Video', 'Video') : it.kind === 'audio' ? L('Sound', 'Sauti') : L('Photo', 'Picha');
        return (
          <View key={it.key} style={{ width: TILE, gap: 4 }}>
            <View accessible accessibilityLabel={`${label} ${i + 1}`} style={{ width: TILE, height: TILE, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: it.state === 'failed' ? p.danger : p.line, backgroundColor: it.kind === 'video' ? '#0B3440' : p.tealSoft }}>
              {it.kind === 'image' ? <Image source={{ uri: it.uri }} style={{ width: TILE, height: TILE, opacity: it.state === 'ready' ? 1 : 0.55 }} /> : null}
              {it.kind === 'video' ? (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  <Icon name="play" size={26} color="#fff" />
                  {it.durationS ? <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{clock(it.durationS)}</Text> : null}
                </View>
              ) : null}
              {it.kind === 'audio' ? (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 6, gap: 2 }}>
                  <Icon name="music" size={26} color={p.tealInk} />
                  <Text numberOfLines={2} style={{ color: p.text, fontSize: 11, fontWeight: '600', textAlign: 'center' }}>{it.name ?? label}</Text>
                </View>
              ) : null}
              {it.state === 'sending' ? (
                <View style={{ position: 'absolute', left: 6, right: 6, bottom: 6, height: 4, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.25)', overflow: 'hidden' }}>
                  <View style={{ width: `${Math.round(it.progress * 100)}%`, height: 4, backgroundColor: p.teal }} />
                </View>
              ) : null}
              {it.state === 'checking' ? (
                <Text style={{ position: 'absolute', bottom: 4, left: 4, right: 4, fontSize: 11, fontWeight: '700', color: it.kind === 'video' ? '#fff' : p.text, textAlign: 'center' }}>{L('Checking…', 'Inakaguliwa…')}</Text>
              ) : null}
              {it.state === 'failed' ? (
                <Pressable onPress={() => onRetry(it)} accessibilityRole="button" accessibilityLabel={L('Send again', 'Tuma tena')} style={press({ position: 'absolute', left: 14, right: 14, bottom: 8, minHeight: 30, borderRadius: 15, backgroundColor: p.danger, alignItems: 'center', justifyContent: 'center' })}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{L('Retry', 'Tena')}</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => onRemove(it)} hitSlop={6} accessibilityRole="button" accessibilityLabel={it.state === 'sending' ? L('Stop sending and remove', 'Acha kutuma na uondoe') : L('Remove', 'Ondoa')} style={press({ position: 'absolute', top: 3, right: 3, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' })}>
                <Icon name="x" size={14} color="#fff" strokeWidth={2.5} />
              </Pressable>
            </View>
            {items.length > 1 ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Pressable onPress={() => onMove(it, -1)} disabled={i === 0} hitSlop={4} accessibilityRole="button" accessibilityLabel={L(`Move ${label.toLowerCase()} earlier`, `Sogeza ${label.toLowerCase()} mbele`)} style={press({ width: 40, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', opacity: i === 0 ? 0.3 : 1 })}>
                  <Icon name="chevron-left" size={16} color={p.tealInk} strokeWidth={2.5} />
                </Pressable>
                <Pressable onPress={() => onMove(it, 1)} disabled={i === items.length - 1} hitSlop={4} accessibilityRole="button" accessibilityLabel={L(`Move ${label.toLowerCase()} later`, `Sogeza ${label.toLowerCase()} nyuma`)} style={press({ width: 40, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', opacity: i === items.length - 1 ? 0.3 : 1 })}>
                  <Icon name="chevron-right" size={16} color={p.tealInk} strokeWidth={2.5} />
                </Pressable>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
