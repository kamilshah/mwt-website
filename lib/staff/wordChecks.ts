// Word checks for religious guidance (constitution R5; AI never drafts it). They can't catch every wording, so a person also
// confirms there is none. They refuse too much rather than too little: changing a line is cheap.
// cspell:ignore wajib farz ahadith fatawa ayat scriptur obligat kaff arah jannah akhirah sadaq
const SCRIPTURE_OR_RULING =
  /\b(qur['’]?an\w*|kor?ran\w*|hadiths?|ahadith|sunnah?|fatwas?|fatawa|fiqh|nisab|ayahs?|ayat|surahs?|verses?|scriptur\w*|prophet\w*|halal|haram|shari['’]?ah?|allah\w*|obligat\w*|compulsory|mandatory|wajib|fardh?|farz|pillars?|sin|sins|sinful|rulings?|scholars?|kaff?arah?|fid[iy]+ah?|fitrah?|fitra|eid prayers?)\b|ﷺ|\b(muslims?|believers?)\b.{0,40}\b(must|should|have to|has to|need to|needs to|required?|expected)\b|\b(zakat|zakah|sadaqah?)\b.{0,20}\b(due|required|owed?|necessary)\b/i;
// What someone must give, in either order: "Zakat must be paid", "you have to give Zakat". "The ads must mention our Zakat page"
// says nothing about giving, so it passes.
const CAUSE = String.raw`\b(zakat|zakah|sadaqah?)\b`;
const OBLIGED = new RegExp(
  [
    String.raw`${CAUSE}[^.\n]{0,40}\b(must|should|have to|has to|need to|needs to|ought to|owes?|duty|duties|minimum|at least|2\.5)\b`,
    String.raw`\b(must|should|have to|has to|need to|needs to|ought to|required to|supposed to)\b[^.\n]{0,20}\b(give|pay|donate|offer|calculate|send)\b[^.\n]{0,40}${CAUSE}`,
    String.raw`\b(owes?|owed|owing|due|duty|duties)\b[^.\n]{0,40}${CAUSE}`,
  ].join('|'),
  'i',
);
/** Wording that reads as scripture or a ruling. Naming a cause such as Zakat is fine here. */
export const mentionsRuling = (text: string): boolean => SCRIPTURE_OR_RULING.test(text) || OBLIGED.test(text);

// A page can say far more than an ad, so for pages even naming Zakat or Sadaqah is refused, and so is what Islam teaches.
const PAGE_ONLY =
  /\b(zak[aā]+[ht]|sadaq\w*|fitrana|jannah|akhirah|paradise|hereafter)\b|\bislam(ic)?\b.{0,30}\b(says?|teach\w*|tells?|requires?|commands?|encourages?|law)\b|\b(required|duty|taught|encouraged)\b.{0,10}\bislam\b/i;
export const mentionsGuidance = (text: string): boolean => PAGE_ONLY.test(text) || mentionsRuling(text);
