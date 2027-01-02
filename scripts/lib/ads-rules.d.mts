// Types for ads-rules.mjs, so the staff ads page (lib/staff/ads/) can use the same rules as the campaign files.
export type Keyword = { text: string; match: 'broad' | 'phrase' | 'exact' };
export type Sitelink = { text: string; url: string; description1?: string; description2?: string };
export type CampaignAd = { headlines: string[]; descriptions: string[]; url: string; path1?: string; path2?: string };
export type Campaign = {
  name: string;
  budget: { dailyAmount: number; currency: string };
  bidding: { strategy: 'maximize-clicks' | 'maximize-conversions'; maxCpc?: number };
  searchPartners: boolean;
  languages: string[];
  locations: string[];
  euPoliticalAds: boolean;
  negativeKeywords: Keyword[];
  sitelinks: Sitelink[];
  callouts: string[];
  adGroups: { name: string; keywords: Keyword[]; ads: CampaignAd[] }[];
};
export function adLength(text: string): number;
export function campaignProblems(campaign: unknown, siteUrl: string): string[];
