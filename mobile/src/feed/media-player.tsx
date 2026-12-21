import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { mediaUrl } from '@/auth/api';
import { usePalette } from '@/auth/kit';

const clock = (s: number) => (Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
const pressed = (base: object) => ({ pressed: on }: { pressed: boolean }) => [base, { transform: [{ scale: on ? 0.97 : 1 }] }];

/**
 * A video on a post. Nothing is loaded until the person taps play, so a feed full of videos stays light.
 * The file comes from the API (/v1/media/<id>), which checks who may see it; the storage bucket stays private.
 */
export function PostVideo({ url, label }: { url: string; label: string }) {
  const [on, setOn] = useState(false);
  return (
    <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12, overflow: 'hidden', backgroundColor: '#0B3440' }}>
      {on ? (
        <VideoPlayerView url={url} />
      ) : (
        <Pressable onPress={() => setOn(true)} accessibilityRole="button" accessibilityLabel={label} style={pressed({ flex: 1, alignItems: 'center', justifyContent: 'center' })}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#0B3440', fontSize: 22, marginLeft: 3 }}>▶</Text>
          </View>
        </Pressable>
      )}
    </View>
  );
}

function VideoPlayerView({ url }: { url: string }) {
  const player = useVideoPlayer({ uri: mediaUrl(url) }, (p) => p.play());
  return <VideoView player={player} nativeControls contentFit="contain" style={{ flex: 1 }} />;
}

/** A sound file on a post (a song, a short sermon, a testimony). Loads when the person taps play. */
export function PostAudio({ url, label }: { url: string; label: string }) {
  const p = usePalette();
  const [on, setOn] = useState(false);
  if (on) return <AudioPlayerRow url={url} label={label} />;
  return (
    <Pressable onPress={() => setOn(true)} accessibilityRole="button" accessibilityLabel={label} style={pressed({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 12, borderRadius: 12, backgroundColor: p.tealSoft })}>
      <PlayDot playing={false} />
      <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: p.text }}>{label}</Text>
    </Pressable>
  );
}

function AudioPlayerRow({ url, label }: { url: string; label: string }) {
  const p = usePalette();
  const player = useAudioPlayer({ uri: mediaUrl(url) }, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [started, setStarted] = useState(false);
  if (!started && status.isLoaded) {
    setStarted(true);
    player.play();
  }
  const toggle = () => {
    if (status.playing) return player.pause();
    if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.25)) void player.seekTo(0);
    player.play();
  };
  const share = status.duration > 0 ? Math.min(1, status.currentTime / status.duration) : 0;
  return (
    <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={`${label}, ${status.playing ? 'pause' : 'play'}`} style={pressed({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 12, borderRadius: 12, backgroundColor: p.tealSoft })}>
      <PlayDot playing={status.playing} />
      <View style={{ flex: 1, gap: 6 }}>
        <View style={{ height: 3, borderRadius: 2, backgroundColor: p.line, overflow: 'hidden' }}>
          <View style={{ width: `${share * 100}%`, height: 3, backgroundColor: p.teal }} />
        </View>
        <Text style={{ fontSize: 12, color: p.text2, fontVariant: ['tabular-nums'] }}>{clock(status.currentTime)} / {clock(status.duration)}</Text>
      </View>
    </Pressable>
  );
}

function PlayDot({ playing }: { playing: boolean }) {
  const p = usePalette();
  return (
    <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: p.teal, alignItems: 'center', justifyContent: 'center' }}>
      {playing ? (
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <View style={{ width: 4, height: 14, borderRadius: 1, backgroundColor: p.onTeal }} />
          <View style={{ width: 4, height: 14, borderRadius: 1, backgroundColor: p.onTeal }} />
        </View>
      ) : (
        <Text style={{ color: p.onTeal, fontSize: 15, marginLeft: 2 }}>▶</Text>
      )}
    </View>
  );
}
