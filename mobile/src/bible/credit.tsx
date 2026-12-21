import { Linking, Pressable, Text, View } from 'react-native';
import { usePalette } from '@/auth/kit';
import type { Version } from './data';

export const VERSION_NAME: Record<Version, { short: string; en: string; sw: string }> = {
  kjv: { short: 'KJV', en: 'English (KJV)', sw: 'Kiingereza (KJV)' },
  onmm: { short: 'Neno', en: 'Swahili (Open Neno)', sw: 'Kiswahili (Neno)' },
};

/** The credit and licence notice that Biblica requires wherever the Swahili text is shown. */
export function Credit({ version, lang }: { version: Version; lang: 'en' | 'sw' }) {
  const p = usePalette();
  if (version === 'kjv') return <Text style={{ fontSize: 12, color: p.text2 }}>{lang === 'sw' ? 'King James Version, bila hakimiliki (public domain).' : 'King James Version, public domain.'}</Text>;
  const small = { fontSize: 12, lineHeight: 17, color: p.text2 } as const;
  return (
    <View style={{ gap: 4 }}>
      <Text style={small}>Biblica® Toleo Wazi Neno: Maandiko Matakatifu™ ONMM™ Hakimiliki © 2018, 2024 na Biblica, Inc.</Text>
      <Text style={small}>Biblica® Open Kiswahili Contemporary Scriptures™ Copyright © 2018, 2024 by Biblica, Inc.</Text>
      <Text style={small}>“Biblica” is a trademark registered in the United States Patent and Trademark Office by Biblica, Inc. Used with permission.</Text>
      <Text style={small}>{lang === 'sw' ? 'Kazi ya asili ya Biblica, Inc. inapatikana bila bei katika tovuti za www.biblica.com na open.bible. Maneno ya aya hayajabadilishwa.' : 'The original work by Biblica, Inc. is available for free at www.biblica.com and open.bible. The words of the verses are not changed.'}</Text>
      <Pressable onPress={() => void Linking.openURL('https://creativecommons.org/licenses/by-sa/4.0/')} accessibilityRole="link">
        <Text style={{ ...small, textDecorationLine: 'underline' }}>{lang === 'sw' ? 'Imetolewa chini ya leseni ya Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0).' : 'Shared under the Creative Commons Attribution-ShareAlike 4.0 licence (CC BY-SA 4.0).'}</Text>
      </Pressable>
    </View>
  );
}
