import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, errorText } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { Icon, usePalette } from '@/auth/kit';
import { useTheme } from '@/hooks/use-theme';
import { PostCard } from './post-card';
import { timeAgo, type Post } from './types';

type Comment = { id: string; body: string; at: string; mine: boolean; author: { name: string; username: string | null } };

/** One post with its comments, and a box to add one. */
export function PostDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const theme = useTheme();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        api<{ post: Post }>(`/v1/posts/${id}`, { auth: !!me }),
        api<{ comments: Comment[] }>(`/v1/posts/${id}/comments`, { auth: !!me }),
      ]);
      setPost(a.post);
      setComments(b.comments);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [id, me]);
  useEffect(() => {
    void load();
  }, [load]);

  async function send() {
    if (!me) return router.push('/sign-in' as never);
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api(`/v1/posts/${id}/comments`, { body: { body: text.trim() } });
      setText('');
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  async function removeComment(cid: string) {
    try {
      await api(`/v1/comments/${cid}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 6 }}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel={L('Back', 'Rudi')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="back" color={p.text} />
          </Pressable>
          <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: '700', color: p.text }}>{L('Post', 'Chapisho')}</Text>
        </View>
      </SafeAreaView>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
            {post ? <PostCard post={post} detail onChange={(n) => (n ? setPost(n) : router.back())} /> : <Text style={{ padding: 24, color: p.text2 }}>{error}</Text>}
            {post?.commentsOn ? (
              <View style={{ padding: 14, gap: 12 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: p.text }}>{L('Comments', 'Maoni')} ({comments.length})</Text>
                {comments.map((c) => (
                  <View key={c.id} style={{ gap: 2 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: p.text }}>{c.author.name} <Text style={{ fontWeight: '400', color: p.text2 }}>{c.author.username ? `@${c.author.username} · ` : ''}{timeAgo(c.at, lang)}</Text></Text>
                    <Text style={{ fontSize: 15, lineHeight: 21, color: p.text }}>{c.body}</Text>
                    {c.mine ? <Pressable onPress={() => removeComment(c.id)} style={{ minHeight: 32, justifyContent: 'center' }}><Text style={{ fontSize: 12, color: p.text2 }}>{L('Delete', 'Futa')}</Text></Pressable> : null}
                  </View>
                ))}
                {error && post ? <Text style={{ color: p.danger }}>{error}</Text> : null}
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <TextInput
                    accessibilityLabel={L('Write a comment', 'Andika maoni')}
                    placeholder={me ? L('Write a comment…', 'Andika maoni…') : L('Sign in to comment', 'Ingia ili utoe maoni')}
                    placeholderTextColor={p.text2}
                    value={text}
                    onChangeText={setText}
                    multiline
                    maxLength={1000}
                    editable={!!me}
                    style={{ flex: 1, minHeight: 46, maxHeight: 120, borderWidth: 1.5, borderColor: p.line, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, color: p.text, backgroundColor: p.card, fontSize: 15 }}
                  />
                  <Pressable onPress={send} disabled={busy} accessibilityRole="button" style={{ minHeight: 46, paddingHorizontal: 16, borderRadius: 14, backgroundColor: p.teal, justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
                    <Text style={{ color: p.onTeal, fontWeight: '700' }}>{me ? L('Send', 'Tuma') : L('Sign in', 'Ingia')}</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}
