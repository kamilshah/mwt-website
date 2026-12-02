import data from '@/content/videos.json';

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
  transcript: string | null;
  source: string;
  showsPeople: boolean;
  consentRef?: string;
};

export const VIDEOS: readonly Video[] = data.videos;
export const videosForFund = (slug: string) => VIDEOS.filter((v) => v.fund === slug);
export const homeVideos = () => VIDEOS.filter((v) => v.onHome);
