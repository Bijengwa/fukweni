import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, errorText } from '@/auth/api';
import { useT } from '@/auth/i18n';
import { usePalette } from '@/auth/kit';
import { useTheme } from '@/hooks/use-theme';

export type ChurchItem = {
  id: string; name: string; shortName: string | null; handle: string | null; bio: string | null; verified: boolean;
  tradition: { en: string; sw: string } | null; address: string | null; region: string | null; district: string | null; ward: string | null;
  distanceKm: number | null;
};

/** Find a church: type a name or place, or tap "Near me" to sort by distance. Your place is used once and never saved. */
export function ChurchesHome() {
  const p = usePalette();
  const theme = useTheme();
  const { lang } = useT();
  const router = useRouter();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [items, setItems] = useState<ChurchItem[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  useEffect(() => {
    const id = setTimeout(() => setQuery(text.trim()), 350);
    return () => clearTimeout(id);
  }, [text]);

  const load = useCallback(
    async (offset = 0) => {
      setError('');
      try {
        const q = new URLSearchParams();
        if (offset) q.set('offset', String(offset));
        if (query) q.set('q', query);
        if (here) {
          q.set('lat', String(here.lat));
          q.set('lng', String(here.lng));
        }
        const s = q.toString();
        const r = await api<{ churches: ChurchItem[]; next: number | null }>(`/v1/churches${s ? `?${s}` : ''}`, { auth: false });
        setItems((old) => (offset ? [...old, ...r.churches] : r.churches));
        setNext(r.next);
      } catch (err) {
        setError(errorText(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [query, here],
  );
  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  async function nearMe() {
    if (here) {
      setHere(null);
      setNote('');
      return;
    }
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setNote(L('Location is off. You can still search by name or place.', 'Mahali pamezimwa. Bado unaweza kutafuta kwa jina au eneo.'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setHere({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      setNote(L('Sorted by distance from you. Your place is not saved.', 'Imepangwa kwa umbali kutoka ulipo. Mahali pako hapahifadhiwi.'));
    } catch {
      setNote(L('Could not find your place. Try again, or search by name.', 'Imeshindwa kupata ulipo. Jaribu tena, au tafuta kwa jina.'));
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, minHeight: 50 }}>
          <Text accessibilityRole="header" style={{ flex: 1, fontSize: 22, fontWeight: '800', color: p.text }}>{L('Churches', 'Makanisa')}</Text>
          <Pressable onPress={nearMe} accessibilityRole="button" accessibilityState={{ selected: !!here }} style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: p.teal, backgroundColor: here ? p.teal : p.card, justifyContent: 'center' }}>
            <Text style={{ fontWeight: '700', color: here ? p.onTeal : p.tealInk }}>{L('Near me', 'Karibu nami')}</Text>
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
          <TextInput accessibilityLabel={L('Search churches', 'Tafuta makanisa')} placeholder={L('Church name or place', 'Jina la kanisa au eneo')} placeholderTextColor={p.text2} value={text} onChangeText={setText} style={{ minHeight: 44, borderWidth: 1.5, borderColor: p.line, borderRadius: 14, paddingHorizontal: 14, fontSize: 15, color: p.text, backgroundColor: theme.background }} />
          {note ? <Text style={{ fontSize: 12, color: p.text2, marginTop: 6 }}>{note}</Text> : null}
        </View>
      </SafeAreaView>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(x) => x.id}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          contentContainerStyle={{ paddingTop: 8, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
          onEndReachedThreshold={0.6}
          onEndReached={() => next != null && void load(next)}
          ListEmptyComponent={<Text style={{ textAlign: 'center', color: p.text2, padding: 32, fontSize: 15 }}>{error || L('No churches found. Try another name or place.', 'Hakuna kanisa lililopatikana. Jaribu jina au eneo lingine.')}</Text>}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push({ pathname: '/church/[id]', params: { id: item.id } } as never)} accessibilityRole="button" style={{ backgroundColor: p.card, borderTopWidth: 1, borderBottomWidth: 1, borderColor: p.line, padding: 14, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ flex: 1, fontSize: 17, fontWeight: '700', color: p.text }}>{item.name}</Text>
                {item.verified ? <Text style={{ fontSize: 12, fontWeight: '800', color: p.tealInk }}>✓ {L('Verified', 'Imethibitishwa')}</Text> : null}
              </View>
              <Text style={{ fontSize: 13, color: p.text2 }}>
                {[item.tradition?.[lang], item.ward, item.region].filter(Boolean).join(' · ')}
              </Text>
              {item.address ? <Text style={{ fontSize: 13, color: p.text2 }}>{item.address}</Text> : null}
              {item.distanceKm != null ? <Text style={{ fontSize: 13, fontWeight: '700', color: p.tealInk }}>{item.distanceKm} km {L('away', 'kutoka hapa')}</Text> : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}
