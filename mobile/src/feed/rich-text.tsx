import { useRouter } from 'expo-router';
import { Text, type TextProps } from 'react-native';

import { usePalette } from '@/auth/kit';

/**
 * Post text with tappable #tags (open the tag page) and @mentions (open the person's page).
 * Only mentions the server linked are tappable: someone under 18 or no longer active stays plain text.
 */
export function RichText({ text, mentions, ...rest }: TextProps & { text: string; mentions: string[] }) {
  const p = usePalette();
  const router = useRouter();
  const linked = new Set(mentions.map((m) => m.toLowerCase()));
  const parts: { s: string; tag?: string; user?: string }[] = [];
  const re = /(^|[^\p{L}\p{N}_@.#&])([#@])([\p{L}\p{N}_.-]{2,40})/gu;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = (m.index ?? 0) + m[1]!.length;
    const sign = m[2]!;
    let word = m[3]!;
    word = sign === '@' ? word.replace(/[.-]+$/, '') : (/^[\p{L}\p{N}_]+/u.exec(word)?.[0] ?? '');
    const ok = sign === '#' ? word.length >= 2 : linked.has(word.toLowerCase());
    if (!ok) continue;
    if (at > last) parts.push({ s: text.slice(last, at) });
    parts.push(sign === '#' ? { s: `#${word}`, tag: word.toLowerCase() } : { s: `@${word}`, user: word.toLowerCase() });
    last = at + 1 + word.length;
  }
  if (last < text.length) parts.push({ s: text.slice(last) });
  return (
    <Text {...rest}>
      {parts.map((x, i) =>
        x.tag || x.user ? (
          <Text
            key={i}
            accessibilityRole="link"
            suppressHighlighting={false}
            onPress={() => router.push((x.tag ? `/tag/${encodeURIComponent(x.tag)}` : `/people/${x.user}`) as never)}
            style={{ color: p.tealInk, fontWeight: '700' }}>
            {x.s}
          </Text>
        ) : (
          x.s
        ),
      )}
    </Text>
  );
}
