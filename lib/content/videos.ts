import data from '@/content/videos.json';

export type TranscriptSegment = { start: number; end: number; lang: 'en' | 'ur' | 'note'; text: string };

/** A video of our work (content/videos.json). `consentRef` stays in the data and is never shown (constitution R6). */
export type Video = {
  id: string;
  src: string;
  poster: string;
  title: string;
  caption: string;
  fund: string | null;
  onHome: boolean;
  durationSeconds: number;
  /** WebVTT captions with the same text as the transcript. */
  captions?: string;
  /** Timed transcript; `lang` "ur" = Urdu speech in the charity's translation, "note" = a non-speech note. */
  transcript: TranscriptSegment[] | null;
  transcriptSource?: string;
  source: string;
  showsPeople: boolean;
  consentRef?: string;
};

export const VIDEOS: readonly Video[] = data.videos as Video[];

/** 0:02 style timestamp. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const videosForFund = (slug: string) => VIDEOS.filter((v) => v.fund === slug);
export const homeVideos = () => VIDEOS.filter((v) => v.onHome);
