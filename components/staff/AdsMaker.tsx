'use client';
// T-129: write, check, approve and upload Google ads (REQ-ADS-003). The server repeats every check made here.
import { useCallback, useEffect, useRef, useState } from 'react';
import { adLength } from '@/scripts/lib/ads-rules.mjs';
import { AD_LIMITS, adsClaims, adsProblems, type AdGroup, type AdsDoc } from '@/lib/staff/ads/doc';
import { CURRENCY, DAILY_LIMIT, PAGES, STANDARD, pageFor, pageUrl } from '@/lib/staff/ads/standard';
import { personalDetails } from '@/lib/staff/doc';
import { CONTACT_EMAIL, SITE_URL } from '@/lib/site';
import StaffNav from './StaffNav';
import { call } from './client';
import { openGoogleSignIn, takeGoogleReply } from './googleSignIn';

type Status = 'draft' | 'back' | 'waiting' | 'uploading' | 'uploaded' | 'unknown';
type Listed = { id: string; name: string; budget: string; status: Status; at: string; mayApprove: boolean };
type List = { ads: Listed[]; role: 'owner' | 'approver' | 'staff'; upload: 'live' | 'test' | 'off' };
type Me = { ai: { limit: number; used: number; ready: boolean } };
type Saved = { id: string; rev: number; status: Status; note: string; doc: AdsDoc; log: { action: string; note: string; at: string; you: boolean }[]; mayApprove: boolean; running?: number | null };
type Screen = 'loading' | 'closed' | 'home' | 'add' | 'ads';

const SITE_NAME = SITE_URL.replace('https://', '');
const STATUS_NAMES: Record<Status, string> = {
  draft: 'Draft',
  back: 'Sent back',
  waiting: 'Waiting for approval',
  uploading: 'Uploading',
  uploaded: 'In Google Ads',
  unknown: 'Needs checking in Google Ads',
};
const LISTS: [string, Status[]][] = [
  ['Waiting for approval', ['waiting', 'uploading', 'unknown']],
  ['Being written', ['draft', 'back']],
  ['In Google Ads', ['uploaded']],
];
const HISTORY: Record<string, string> = {
  draft: 'Drafted with AI',
  write: 'Started by hand',
  save: 'Changed',
  submit: 'Sent for approval',
  withdraw: 'Taken back to change',
  back: 'Sent back',
  approve: 'Approved',
  upload: 'Uploaded to Google Ads, paused',
  refused: 'Not accepted by Google',
  failed: 'Upload stopped',
  unclear: 'Upload result not clear',
  found: 'Confirmed as there and paused',
  'not-found': 'Not found in Google Ads',
};
const CLAIM_NAMES: Record<string, string> = { money: 'Amount', percentage: 'Percentage', number: 'Number', date: 'Date', quotation: 'Quote', person: 'Name' };
const when = (at: string) => new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' });
const money = (value: number | string) => `${CURRENCY} ${value}`;

/** One way Google may put an ad together: it picks the lines itself. */
function Preview({ group, page }: { group: AdGroup; page: string }) {
  const [mix, setMix] = useState(0);
  const heads = group.headlines.filter((t) => t.trim());
  const texts = group.descriptions.filter((t) => t.trim());
  const pick = (list: string[], count: number) => Array.from({ length: Math.min(count, list.length) }, (_, i) => list[(mix * count + i) % list.length]);
  return (
    <div className="staff-ad">
      <p>
        Sponsored
        <br />
        {SITE_NAME} › donate › {pageFor(page)?.path}
      </p>
      <p className="staff-ad-title">{pick(heads, 3).join(' | ') || 'Your headlines'}</p>
      <p>{pick(texts, 2).join(' ') || 'Your descriptions'}</p>
      <button type="button" className="staff-link" onClick={() => setMix(mix + 1)}>
        Show another mix
      </button>
    </div>
  );
}

/** A list of short lines, each with the characters it has used. */
function Lines({ id, label, lines, most, max, onChange }: { id: string; label: string; lines: string[]; most: number; max: number; onChange: (next: string[]) => void }) {
  return (
    <fieldset>
      <legend>{label}s</legend>
      {lines.map((text, i) => {
        const length = adLength(text.trim());
        return (
          <div className="staff-line" key={`${i}-${lines.length}`}>
            <textarea id={`${id}-${i}`} rows={max > 50 ? 3 : 1} aria-label={`${label} ${i + 1}`} aria-describedby={`${id}-${i}-n`} aria-invalid={length > max} value={text} onChange={(e) => onChange(lines.map((t, j) => (j === i ? e.target.value.replace(/\n/g, ' ') : t)))} />
            <span id={`${id}-${i}-n`} className={length > max ? 'staff-over' : undefined}>
              {length}/{max}
              {length > max && ' too long'}
            </span>
            <button type="button" className="staff-link" onClick={() => onChange(lines.filter((_, j) => j !== i))}>
              Remove <span className="visually-hidden">{`${label} ${i + 1}`}</span>
            </button>
          </div>
        );
      })}
      {lines.length < most && (
        <button type="button" className="staff-link" onClick={() => onChange([...lines, ''])}>
          Add a {label.toLowerCase()}
        </button>
      )}
    </fieldset>
  );
}

/** Search phrases as typed, one to a line. Kept as text while someone types, so a new line isn't lost. */
function Phrases({ id, value, onChange }: { id: string; value: string[]; onChange: (next: string[]) => void }) {
  const [text, setText] = useState(value.join('\n'));
  return (
    <div className="field">
      <label htmlFor={id}>Search phrases, one on each line</label>
      <textarea
        id={id}
        rows={Math.max(5, value.length + 1)}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.split('\n').map((t) => t.trim()).filter(Boolean).slice(0, AD_LIMITS.keywords));
        }}
      />
    </div>
  );
}

export default function AdsMaker() {
  const [screen, setScreen] = useState<Screen>('loading');
  const [list, setList] = useState<List | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [ad, setAd] = useState<Saved | null>(null);
  const [doc, setDoc] = useState<AdsDoc | null>(null);
  const [dirty, setDirty] = useState(false);
  const [page, setPage] = useState('');
  const [notes, setNotes] = useState('');
  const [budget, setBudget] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const started = useRef(false);

  const show = (saved: Saved, words = '') => {
    setAd(saved);
    setDoc(saved.doc);
    setDirty(false);
    setNote('');
    setMessage(words);
    setScreen('ads');
  };

  const home = useCallback(async () => {
    const [who, ads] = await Promise.all([call<Me>('me'), call<List>('ads')]);
    if (!who.ok || !ads.ok) {
      setMessage(!who.ok ? who.error : !ads.ok ? ads.error : '');
      setScreen('closed');
      return false;
    }
    setMe(who);
    setList(ads);
    setDirty(false);
    setScreen('home');
    window.scrollTo(0, 0);
    return true;
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      // Back from Google: take its one-time code out of the address before anything else, then upload.
      const google = takeGoogleReply();
      if (google) setBusy('Uploading to Google Ads. This can take a minute, so keep this page open…');
      if (!(await home()) || !google) return setBusy('');
      const reply = await call<Saved>('ads/upload', 'POST', google);
      setBusy('');
      if (reply.ok) return show(reply);
      const about = (reply as { id?: string }).id;
      const saved = about ? await call<Saved>(`ads/${about}`) : null;
      if (saved?.ok) show(saved, reply.error);
      else setMessage(reply.error);
    })();
  }, [home]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function work<T>(label: string, task: () => Promise<T>): Promise<T> {
    setBusy(label);
    setMessage('');
    try {
      return await task();
    } finally {
      setBusy('');
    }
  }
  const change = (patch: Partial<AdsDoc>) => {
    setDoc((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
  };
  /** Changing the words means comparing them with the page again. */
  const setGroup = (i: number, patch: Partial<AdGroup>) => doc && change({ groups: doc.groups.map((g, j) => (j === i ? { ...g, ...patch } : g)), compared: false, noGuidance: false });

  const open = (id: string) =>
    work('Opening…', async () => {
      const reply = await call<Saved>(`ads/${id}`);
      if (!reply.ok) return setMessage(reply.error);
      show(reply);
      window.scrollTo(0, 0);
    });
  const make = (ai: boolean) =>
    work(ai ? 'Writing your ads. This can take a minute…' : 'Starting your ads…', async () => {
      const reply = await call<Saved>('ads/draft', 'POST', { ai, page, notes, budget });
      if (!reply.ok) return setMessage(reply.error);
      setNotes('');
      show(reply, ai ? 'Here’s a draft. Check every line before you send it.' : '');
      window.scrollTo(0, 0);
    });
  async function save(): Promise<Saved | null> {
    if (!ad || !doc) return null;
    if (!dirty) return ad;
    const reply = await call<Saved>(`ads/${ad.id}`, 'PUT', { rev: ad.rev, doc });
    if (!reply.ok) {
      setMessage(reply.error);
      return null;
    }
    show(reply);
    return reply;
  }
  const act = (action: string, label: string, done: string, body: Record<string, unknown> = {}) =>
    work(label, async () => {
      const saved = await save();
      if (!saved) return;
      const reply = await call<Saved>(`ads/${saved.id}/${action}`, 'POST', { rev: saved.rev, ...body });
      if (!reply.ok) return setMessage([reply.error, ...(reply.problems ?? [])].join(' '));
      show(reply, done);
      window.scrollTo(0, 0);
    });
  const approve = () =>
    work('Opening Google’s sign-in…', async () => {
      const reply = await call<{ url: string }>(`ads/${ad!.id}/approve`, 'POST', { rev: ad!.rev });
      if (!reply.ok) return setMessage(reply.error);
      openGoogleSignIn(reply.url);
    });
  const remove = () =>
    work('Deleting…', async () => {
      const reply = await call(`ads/${ad!.id}/delete`, 'POST', { rev: ad!.rev });
      if (!reply.ok) return setMessage(reply.error);
      await home();
      setMessage('Deleted.');
    });

  const status = (
    <p className="staff-status" role="status">
      {busy || message}
    </p>
  );
  const nav = <StaffNav here="ads" />;
  const aiLeft = me ? Math.max(0, me.ai.limit - me.ai.used) : 0;
  const aiReady = Boolean(me?.ai.ready) && aiLeft > 0;
  const aiNote = me?.ai.ready ? `${aiLeft} of ${me.ai.limit} AI requests left this month, shared with the page maker.` : 'AI isn’t set up yet. You can still write ads yourself.';

  if (screen === 'loading') return <p role="status">{busy || 'Loading…'}</p>;
  if (screen === 'closed')
    return (
      <>
        <h1>Google ads</h1>
        <p role="alert">{message}</p>
      </>
    );

  if (screen === 'home')
    return (
      <>
        {nav}
        <div className="staff-row staff-row--ends">
          <h1>Google ads</h1>
          <button type="button" className="button" disabled={Boolean(busy)} onClick={() => { setMessage(''); setScreen('add'); }}>
            Make new ads
          </button>
        </div>
        {status}
        {list?.upload === 'test' && <p className="staff-warn">This copy uploads to Google’s test account. Nothing here is shown to the public.</p>}
        {LISTS.map(([title, of]) => {
          const ads = list?.ads.filter((a) => of.includes(a.status)) ?? [];
          return (
            <section key={title}>
              <h2>{title}</h2>
              <ul className="staff-list">
                {ads.map((a) => (
                  <li key={a.id}>
                    <span>
                      <strong>{a.name || 'Untitled'}</strong>
                      <br />
                      {STATUS_NAMES[a.status]}
                      {a.status === 'waiting' && a.mayApprove && ', you can approve it'}. {a.budget && `${money(a.budget)} a day. `}
                      {when(a.at)}
                    </span>
                    <button type="button" className="button button--ghost" disabled={Boolean(busy)} onClick={() => void open(a.id)}>
                      Open <span className="visually-hidden">{a.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {!ads.length && <p>None.</p>}
            </section>
          );
        })}
      </>
    );

  const back = (
    <button
      type="button"
      className="staff-link"
      onClick={() => {
        if (dirty && !window.confirm('Leave without saving your changes?')) return;
        setMessage('');
        void home();
      }}
    >
      Back to all ads
    </button>
  );

  if (screen === 'add') {
    const details = personalDetails(notes, CONTACT_EMAIL);
    const ready = Boolean(page && budget.trim()) && !busy;
    return (
      <>
        {nav}
        {back}
        <h1>Make new ads</h1>
        {status}
        <div className="field">
          <label htmlFor="ad-page">Page the ads lead to</label>
          <select id="ad-page" value={page} onChange={(e) => setPage(e.target.value)}>
            <option value="">Choose a page</option>
            {PAGES.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ad-notes">What are the ads about? Rough notes are fine.</label>
          <p id="ad-notes-help">Leave out religious guidance, such as what someone must give. It isn’t for AI to write.</p>
          <textarea id="ad-notes" aria-describedby="ad-notes-help" rows={8} maxLength={AD_LIMITS.notes} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {details.length > 0 && (
          <p className="staff-warn" role="alert">
            Take these out first. They are never sent to AI: {details.join(', ')}
          </p>
        )}
        <div className="field">
          <label htmlFor="ad-budget">Most to spend in a day, in US dollars</label>
          <input id="ad-budget" type="text" inputMode="decimal" maxLength={9} value={budget} onChange={(e) => setBudget(e.target.value)} aria-describedby="ad-budget-help" />
          <p id="ad-budget-help">
            Google’s limit is {money(DAILY_LIMIT)} a day for all of the charity’s campaigns together.
          </p>
        </div>
        <div className="button-row">
          <button type="button" className="button" disabled={!ready || !aiReady || !notes.trim() || details.length > 0} onClick={() => void make(true)}>
            Draft my ads with AI
          </button>
          <button type="button" className="button button--ghost" disabled={!ready} onClick={() => void make(false)}>
            Write them myself
          </button>
        </div>
        <p>{aiNote} AI writes a draft only. You check it, and an approver decides.</p>
      </>
    );
  }

  if (!ad || !doc) return null;
  const target = pageFor(doc.page);
  // A person said it was there and paused, rather than the website reading it back.
  const confirmed = ad.log[0]?.action === 'found';
  const history = (
    <section>
      <h2>History</h2>
      <ul>
        {ad.log.map((e, i) => (
          <li key={i}>
            {HISTORY[e.action] ?? e.action}
            {e.you && ' by you'}, {when(e.at)}
            {e.note && `. ${e.note}`}
          </li>
        ))}
      </ul>
    </section>
  );

  if (ad.status === 'draft' || ad.status === 'back') {
    const todo = adsProblems(doc);
    const claims = adsClaims(doc);
    return (
      <>
        {nav}
        {back}
        <h1>Check your ads</h1>
        {status}
        {ad.status === 'back' && ad.note && (
          <p className="staff-warn">
            <strong>Sent back:</strong> {ad.note}
          </p>
        )}
        <div className="staff-two">
          <div>
            <div className="field">
              <label htmlFor="ad-name">Campaign name, as staff see it in Google Ads</label>
              <input id="ad-name" type="text" maxLength={AD_LIMITS.name} value={doc.name} onChange={(e) => change({ name: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="ad-to">Page the ads lead to</label>
              <select id="ad-to" value={doc.page} onChange={(e) => change({ page: e.target.value, compared: false, noGuidance: false })}>
                {PAGES.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ad-day">Most to spend in a day, in US dollars</label>
              <input id="ad-day" type="text" inputMode="decimal" maxLength={9} value={doc.budget} onChange={(e) => change({ budget: e.target.value })} />
            </div>
            {doc.groups.map((g, i) => (
              <section key={`${ad.id}-${i}-${doc.groups.length}`}>
                <h2>{g.name.trim() || `Ad group ${i + 1}`}</h2>
                <div className="field">
                  <label htmlFor={`g${i}-name`}>Ad group name</label>
                  <input id={`g${i}-name`} type="text" maxLength={100} value={g.name} onChange={(e) => setGroup(i, { name: e.target.value })} />
                </div>
                <Lines id={`g${i}-h`} label="Headline" lines={g.headlines} most={AD_LIMITS.headlines} max={AD_LIMITS.headline} onChange={(headlines) => setGroup(i, { headlines })} />
                <Lines id={`g${i}-d`} label="Description" lines={g.descriptions} most={AD_LIMITS.descriptions} max={AD_LIMITS.description} onChange={(descriptions) => setGroup(i, { descriptions })} />
                <Phrases id={`g${i}-k`} value={g.keywords} onChange={(keywords) => setGroup(i, { keywords })} />
                <h3>How it may look</h3>
                <Preview group={g} page={doc.page} />
                {doc.groups.length > 1 && (
                  <button type="button" className="staff-link" onClick={() => change({ groups: doc.groups.filter((_, j) => j !== i), compared: false, noGuidance: false })}>
                    Remove this ad group
                  </button>
                )}
              </section>
            ))}
            {doc.groups.length < AD_LIMITS.groups && (
              <button type="button" className="button button--ghost" onClick={() => change({ groups: [...doc.groups, { name: '', headlines: ['', '', ''], descriptions: ['', ''], keywords: [] }], compared: false, noGuidance: false })}>
                Add an ad group
              </button>
            )}
          </div>
          <div>
            <section>
              <h2>Confirm these are true</h2>
              {claims.map((c) => (
                <label className="field--checkbox" key={c.key}>
                  <input type="checkbox" checked={doc.ticked.includes(c.key)} onChange={(e) => change({ ticked: e.target.checked ? [...doc.ticked, c.key] : doc.ticked.filter((k) => k !== c.key) })} />
                  <span>
                    {CLAIM_NAMES[c.kind] ?? c.kind}: <strong>{c.text}</strong> is right
                  </span>
                </label>
              ))}
              <label className="field--checkbox">
                <input type="checkbox" checked={doc.noGuidance} onChange={(e) => change({ noGuidance: e.target.checked })} />
                <span>The ads hold no scripture, rulings or other religious guidance, and don’t say that all of a donation is passed on</span>
              </label>
              <label className="field--checkbox">
                <input type="checkbox" checked={doc.compared} onChange={(e) => change({ compared: e.target.checked })} />
                <span>
                  I’ve read <a href={pageUrl(doc.page)} target="_blank" rel="noopener noreferrer">the {target?.name} page (opens in a new tab)</a>, and the ads say nothing it doesn’t
                </span>
              </label>
            </section>
            <section>
              <h2>Before you send</h2>
              {todo.length > 0 ? (
                <ul className="staff-warn">
                  {todo.map((t, i) => (
                    <li key={`${i}-${t}`}>{t}</li>
                  ))}
                </ul>
              ) : (
                <p>Ready to send.</p>
              )}
              <div className="button-row">
                <button type="button" className="button" disabled={todo.length > 0 || Boolean(busy)} onClick={() => void act('submit', 'Sending…', 'Sent for approval. Tell your approver it’s waiting.')}>
                  Send for approval
                </button>
                <button type="button" className="button button--ghost" disabled={!dirty || Boolean(busy)} onClick={() => void work('Saving…', async () => { if (await save()) setMessage('Saved.'); })}>
                  Save draft
                </button>
                <button type="button" className="staff-link" disabled={Boolean(busy)} onClick={() => { if (window.confirm('Delete these ads?')) void remove(); }}>
                  Delete
                </button>
              </div>
            </section>
            {history}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {nav}
      {back}
      <h1>{ad.status !== 'uploaded' ? doc.name : confirmed ? 'In Google Ads' : ad.note ? 'Uploaded, but check it now' : 'Uploaded, and paused'}</h1>
      {status}
      {ad.status === 'uploaded' && (
        <section>
          {confirmed ? (
            <>
              <p>
                Google’s answer to the upload wasn’t clear. An approver then looked, and said that <strong>{doc.name}</strong> was in {list?.upload === 'test' ? 'Google’s test account' : 'Google Ads'} and paused.
              </p>
              {ad.note && <p className="staff-warn">What the upload found at the time: {ad.note}</p>}
            </>
          ) : ad.note ? (
            <p className="staff-warn">
              <strong>{doc.name}</strong> was sent to {list?.upload === 'test' ? 'Google’s test account' : 'Google Ads'}, but reading it back found something to check. Open Google Ads and make sure it’s there and paused. Found: {ad.note}
            </p>
          ) : (
            <p>
              <strong>{doc.name}</strong> was added to {list?.upload === 'test' ? 'Google’s test account' : 'Google Ads'}, paused. It isn’t shown to anyone until the Owner switches it on in Google Ads.
            </p>
          )}
          {typeof ad.running === 'number' && (
            <p>
              Campaigns that are on now may spend up to {money(Math.round(ad.running * 100) / 100)} a day. With this one it would be {money(Math.round((ad.running + Number(doc.budget)) * 100) / 100)}. Google’s limit is {money(DAILY_LIMIT)}.
            </p>
          )}
          <p>
            <a href="https://ads.google.com/" target="_blank" rel="noopener noreferrer">
              Open Google Ads (opens in a new tab)
            </a>
          </p>
        </section>
      )}
      {ad.status === 'uploading' && <p className="staff-warn">These ads are being uploaded. Open them again in a few minutes.</p>}
      {ad.status === 'unknown' && (
        <section className="staff-warn">
          <h2>Did it arrive?</h2>
          <p>Google didn’t give a clear answer, so these ads won’t be sent again until someone looks. Open Google Ads and search for a campaign called “{doc.name}”. If it’s there but not paused, pause it first.</p>
          {ad.note && <p>{ad.note}</p>}
          {ad.mayApprove && (
            <div className="button-row">
              <button type="button" className="button" disabled={Boolean(busy)} onClick={() => void act('resolve', 'Saving…', '', { there: true })}>
                It’s there, and paused
              </button>
              <button type="button" className="button button--ghost" disabled={Boolean(busy)} onClick={() => void act('resolve', 'Saving…', 'You can approve these ads again.', { there: false })}>
                It isn’t there
              </button>
            </div>
          )}
        </section>
      )}
      {ad.status === 'waiting' && ad.note && <p className="staff-warn">{ad.note}</p>}
      <div className="staff-two">
        <div>
          <p>
            Up to <strong>{money(doc.budget)} a day</strong>. The ads lead to <a href={pageUrl(doc.page)} target="_blank" rel="noopener noreferrer">{target?.name} (opens in a new tab)</a>.
          </p>
          {doc.groups.map((g, i) => (
            <section key={i}>
              <h2>{g.name}</h2>
              <Preview group={g} page={doc.page} />
              <h3>Headlines</h3>
              <ul>{g.headlines.map((t, n) => <li key={n}>{t}</li>)}</ul>
              <h3>Descriptions</h3>
              <ul>{g.descriptions.map((t, n) => <li key={n}>{t}</li>)}</ul>
              <h3>Search phrases</h3>
              <ul>{g.keywords.map((t, n) => <li key={n}>{t}</li>)}</ul>
            </section>
          ))}
          <details>
            <summary>The same for every campaign</summary>
            <p>Shown in the United Kingdom, to people using Google in English, on Google Search only.</p>
            <h3>Links under the ads</h3>
            <ul>{STANDARD.sitelinks.map((l) => <li key={l.url}>{l.text}: {l.url}</li>)}</ul>
            <h3>Short extra lines</h3>
            <p>{STANDARD.callouts.join(', ')}</p>
            <h3>Never shown for searches with</h3>
            <p>{STANDARD.negativeKeywords.map((k) => k.text).join(', ')}</p>
          </details>
        </div>
        <div>
          {ad.status === 'waiting' && ad.mayApprove && (
            <section>
              <h2>Your decision</h2>
              <p>You’ll sign in to Google with an account that can edit the charity’s Google Ads. The campaign arrives paused.</p>
              {list?.upload === 'off' && <p className="staff-warn">Uploading to Google Ads isn’t set up yet.</p>}
              <button type="button" className="button" disabled={Boolean(busy) || list?.upload === 'off'} onClick={() => void approve()}>
                Approve and upload to Google Ads
              </button>
              <div className="field">
                <label htmlFor="ad-note">Or say what needs changing</label>
                <textarea id="ad-note" rows={3} maxLength={AD_LIMITS.note} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              <div className="button-row">
                <button type="button" className="button button--ghost" disabled={Boolean(busy) || !note.trim()} onClick={() => void act('back', 'Sending back…', 'Sent back.', { note })}>
                  Send back
                </button>
              </div>
            </section>
          )}
          {ad.status === 'waiting' && (
            <section>
              {!ad.mayApprove && <p>{list?.role === 'approver' ? 'You worked on these ads, so another approver has to decide.' : 'An approver has to decide.'}</p>}
              <button type="button" className="staff-link" disabled={Boolean(busy)} onClick={() => void act('withdraw', 'Taking back…', 'You can change these ads again.')}>
                Take back to change
              </button>
            </section>
          )}
          {history}
        </div>
      </div>
    </>
  );
}
