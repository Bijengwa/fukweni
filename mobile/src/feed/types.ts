export type Post = {
  id: string;
  kind: 'text' | 'photo' | 'video' | 'testimony' | 'prayer_request' | 'devotion' | 'sermon' | 'announcement' | 'event' | 'celebration' | 'condolence';
  title: string | null;
  body: string | null;
  verses: string[];
  photos: { id: string; url: string }[];
  /** Everything on the post in order: pictures, videos and sound. Older servers do not send it. */
  /** Usernames in the text that link to a person (adults only). */
  mentions?: string[];
  media?: { id: string; kind: 'image' | 'video' | 'audio'; mime: string; url: string }[];
  amens: number;
  comments: number;
  commentsOn: boolean;
  at: string;
  mine: boolean;
  canDelete: boolean;
  amened: boolean;
  author: { name: string; username: string | null; image: string | null };
  unit: { id: string; name: string } | null;
  sermon: { preacher: string | null; preachedOn: string | null; scripture: string | null; summary: string | null; keyPoints: { point: string; verses?: string[] }[] | null; action: string | null; prayer: string | null; videoUrl: string | null } | null;
};

export const KIND_LABEL: Record<Post['kind'], { en: string; sw: string }> = {
  text: { en: 'Post', sw: 'Chapisho' },
  photo: { en: 'Photo', sw: 'Picha' },
  video: { en: 'Video', sw: 'Video' },
  testimony: { en: 'Testimony', sw: 'Ushuhuda' },
  prayer_request: { en: 'Prayer request', sw: 'Ombi la maombi' },
  devotion: { en: 'Devotion', sw: 'Tafakari' },
  sermon: { en: 'Sermon', sw: 'Mahubiri' },
  announcement: { en: 'Announcement', sw: 'Tangazo' },
  event: { en: 'Event', sw: 'Tukio' },
  celebration: { en: 'Celebration', sw: 'Shangwe' },
  condolence: { en: 'Msiba', sw: 'Msiba' },
};

export function timeAgo(iso: string, lang: 'en' | 'sw' = 'en'): string {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  const sw = lang === 'sw';
  if (s < 3600) return sw ? `dk ${Math.max(1, Math.floor(s / 60))}` : `${Math.max(1, Math.floor(s / 60))}m`;
  if (s < 86400) return sw ? `saa ${Math.floor(s / 3600)}` : `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return sw ? `siku ${Math.floor(s / 86400)}` : `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
