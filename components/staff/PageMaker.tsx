'use client';
// T-128: list, add, check and publish (REQ-CMS-001). The server repeats every check made here.
import { useCallback, useEffect, useId, useState } from 'react';
import CmsPage from '@/components/cms/CmsPage';
import { LIMITS, claimsIn, personalDetails, problems, toPage, toSlug, withoutPersonalDetails, type Doc, type DocBlock, type DocPhoto } from '@/lib/staff/doc';
import { docxText } from '@/lib/staff/docx';
import { CONTACT_EMAIL, SITE_URL } from '@/lib/site';
import Editable from './Editable';
import StaffNav from './StaffNav';
import { call, shrinkPhoto } from './client';

type Me = { ai: { limit: number; used: number; ready: boolean; photos: boolean } };
type Listed = { id: string; slug: string; title: string; live: boolean };
type Saved = { id: string; slug: string; rev: number; live: number | null; doc: Doc; versions: { n: number; published_at: string }[] };
type Screen = 'loading' | 'closed' | 'home' | 'add' | 'edit' | 'done';

const src = (id: string) => `/api/staff/photos/${id}`;
const BLOCK_NAMES = { p: 'Paragraph', h: 'Heading', l: 'List item' } as const;
const CLAIM_NAMES: Record<string, string> = { money: 'Amount', percentage: 'Percentage', number: 'Number', date: 'Date', quotation: 'Quote', person: 'Name' };
const emptyDoc = (notes: string, photos: DocPhoto[]): Doc => ({
  title: '',
  summary: '',
  blocks: (notes.trim() ? notes.trim().split(/\n+/) : ['']).slice(0, LIMITS.blocks).map((x) => ({ t: 'p', x: x.slice(0, LIMITS.block) })),
  photos,
  story: null,
  storyRef: '',
  ticked: [],
  noGuidance: false,
});

/** A question with no answer chosen for the editor: the page can't be published until they pick one. */
function YesNo({ question, value, onAnswer }: { question: string; value: boolean | null; onAnswer: (yes: boolean) => void }) {
  const name = useId();
  return (
    <fieldset>
      <legend>{question}</legend>
      {[true, false].map((yes) => (
        <label className="field--checkbox" key={String(yes)}>
          <input type="radio" name={name} checked={value === yes} onChange={() => onAnswer(yes)} />
          <span>{yes ? 'Yes' : 'No'}</span>
        </label>
      ))}
    </fieldset>
  );
}

export default function PageMaker() {
  const [screen, setScreen] = useState<Screen>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [pages, setPages] = useState<Listed[]>([]);
  const [page, setPage] = useState<Saved | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [dirty, setDirty] = useState(false);
  const [undo, setUndo] = useState<Doc | null>(null);
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<DocPhoto[]>([]);
  const [ask, setAsk] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [refused, setRefused] = useState<string[]>([]);

  const go = (next: Screen, note = '') => {
    setScreen(next);
    setMessage(note);
    setRefused([]);
    window.scrollTo(0, 0);
  };

  const home = useCallback(async () => {
    const [who, list] = await Promise.all([call<Me>('me'), call<{ pages: Listed[] }>('pages')]);
    if (!who.ok || !list.ok) {
      setMessage(!who.ok ? who.error : !list.ok ? list.error : '');
      setScreen('closed');
      return;
    }
    setMe(who);
    setPages(list.pages);
    setScreen('home');
  }, []);

  useEffect(() => {
    // The first load: the server says who this is and what they can see.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void home();
  }, [home]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const open = (saved: Saved) => {
    setPage(saved);
    setDoc(saved.doc);
    setDirty(false);
  };
  const change = (patch: Partial<Doc>) => {
    setDoc((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
    setRefused([]);
  };
  /** Changing the words means looking again for religious guidance. */
  const words = (patch: Partial<Doc>) => change({ ...patch, noGuidance: false });

  async function work<T>(label: string, task: () => Promise<T>): Promise<T> {
    setBusy(label);
    setMessage('');
    try {
      return await task();
    } finally {
      setBusy('');
    }
  }

  const refreshAi = async () => {
    const who = await call<Me>('me');
    if (who.ok) setMe(who);
  };

  async function addPhotos(files: FileList | null, to: DocPhoto[], done: (next: DocPhoto[]) => void) {
    const chosen = [...(files ?? [])];
    if (!chosen.length) return;
    await work('Adding photos…', async () => {
      const next = [...to];
      let note = '';
      for (const file of chosen) {
        if (next.length >= LIMITS.photos) {
          note = `${LIMITS.photos} photos at most.`;
          break;
        }
        try {
          const added = await call<{ id: string; width: number; height: number }>('photos', 'POST', await shrinkPhoto(file));
          if (added.ok) next.push({ id: added.id, width: added.width, height: added.height, alt: '', people: null, consentRef: '' });
          else note = added.error;
        } catch {
          note = `${file.name} isn’t a photo this page can open.`;
        }
      }
      done(next);
      setMessage(note);
    });
  }

  async function readWords(file: File | undefined) {
    if (!file) return;
    try {
      const text = /\.txt$/i.test(file.name) ? await file.text() : await docxText(new Uint8Array(await file.arrayBuffer()));
      setNotes(text.slice(0, LIMITS.notes));
      setMessage(text.length > LIMITS.notes ? 'Only the first part of the document fits. Check nothing important is missing.' : '');
    } catch {
      setMessage('That file couldn’t be read. Use a Word document ending in .docx, or paste the words in.');
    }
  }

  const made = (saved: Saved, note = '') => {
    open(saved);
    setUndo(null);
    setNotes('');
    setPhotos([]);
    go('edit', note);
  };

  const write = () =>
    work('Writing your page. This can take a minute…', async () => {
      const reply = await call<Saved>('draft', 'POST', { text: notes, photos: photos.map((p) => p.id) });
      await refreshAi();
      if (reply.ok) made(reply);
      else setMessage(reply.error);
    });

  const writeByHand = () =>
    work('Starting your page…', async () => {
      const reply = await call<Saved>('pages', 'POST', { doc: emptyDoc(notes, photos) });
      if (reply.ok) made(reply, 'Add a title and a summary, and tidy the words.');
      else setMessage(reply.error);
    });

  /** Saves if there is anything to save, and gives back the saved page. */
  async function save(): Promise<Saved | null> {
    if (!page || !doc) return null;
    if (!dirty) return page;
    const reply = await call<Saved>(`pages/${page.id}`, 'PUT', { rev: page.rev, doc });
    if (!reply.ok) {
      setMessage(reply.error);
      return null;
    }
    open(reply);
    return reply;
  }

  const askAi = () =>
    work('Changing the page…', async () => {
      const saved = await save();
      if (!saved) return;
      const reply = await call<Saved>(`pages/${saved.id}/change`, 'POST', { rev: saved.rev, ask });
      await refreshAi();
      if (!reply.ok) return setMessage(reply.error);
      setUndo(saved.doc);
      open(reply);
      setAsk('');
      setMessage('Done. Check the page again before you publish.');
    });

  const publish = () =>
    work('Publishing…', async () => {
      const saved = await save();
      if (!saved) return;
      const reply = await call<Saved>(`pages/${saved.id}/publish`, 'POST', { rev: saved.rev });
      if (!reply.ok) {
        setRefused(reply.problems ?? []);
        return setMessage(reply.error);
      }
      open(reply);
      go('done');
    });

  const act = (action: 'unpublish' | 'restore', body: Record<string, unknown>, note: string) =>
    work('Working…', async () => {
      const saved = await save();
      if (!saved) return;
      const reply = await call<Saved>(`pages/${saved.id}/${action}`, 'POST', { rev: saved.rev, ...body });
      if (!reply.ok) return setMessage(reply.error);
      open(reply);
      setUndo(null);
      setMessage(note);
    });

  const status = (
    <p className="staff-status" role="status">
      {busy || message}
    </p>
  );
  const aiLeft = me ? Math.max(0, me.ai.limit - me.ai.used) : 0;
  const aiReady = Boolean(me?.ai.ready) && aiLeft > 0;
  const aiNote = me?.ai.ready ? `${aiLeft} of ${me.ai.limit} AI requests left this month.` : 'AI isn’t set up yet. You can still write pages yourself.';

  if (screen === 'loading') return <p role="status">Loading…</p>;
  if (screen === 'closed')
    return (
      <>
        <h1>Website pages</h1>
        <p role="alert">{message}</p>
      </>
    );

  if (screen === 'home')
    return (
      <>
        <StaffNav here="pages" />
        <div className="staff-row staff-row--ends">
          <h1>Your pages</h1>
          <button type="button" className="button" onClick={() => go('add')}>
            Make a new page
          </button>
        </div>
        {status}
        <ul className="staff-list">
          {pages.map((p) => (
            <li key={p.id}>
              <span>
                <strong>{p.title || 'Untitled'}</strong>
                <br />
                {p.live ? 'On the website' : 'Draft, only editors can see it'}
              </span>
              <button
                type="button"
                className="button button--ghost"
                onClick={() =>
                  work('Opening…', async () => {
                    const reply = await call<Saved>(`pages/${p.id}`);
                    if (reply.ok) made(reply);
                    else setMessage(reply.error);
                  })
                }
              >
                Open <span className="visually-hidden">{p.title}</span>
              </button>
            </li>
          ))}
        </ul>
        {!pages.length && <p>No pages yet.</p>}
        <p>{aiNote}</p>
      </>
    );

  const back = (
    <button
      type="button"
      className="staff-link"
      onClick={() => {
        if (dirty && !window.confirm('Leave without saving your changes?')) return;
        setDirty(false);
        void home();
      }}
    >
      Back to your pages
    </button>
  );

  if (screen === 'add') {
    const details = personalDetails(notes, CONTACT_EMAIL);
    return (
      <>
        {back}
        <h1>What’s the page about?</h1>
        {status}
        <div className="staff-two">
          <div>
            <div className="field">
              <label htmlFor="notes">Paste a WhatsApp message, or any notes. They can be rough.</label>
              <textarea id="notes" rows={12} maxLength={LIMITS.notes} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="word">Or use a Word document</label>
              <input id="word" type="file" accept=".docx,.txt" onChange={(e) => void readWords(e.target.files?.[0])} />
            </div>
            {details.length > 0 && (
              <div className="staff-warn" role="alert">
                <p>Take these out first. They are never sent to AI: {details.join(', ')}</p>
                <button type="button" className="button button--ghost" onClick={() => setNotes(withoutPersonalDetails(notes, CONTACT_EMAIL))}>
                  Remove them for me
                </button>
              </div>
            )}
          </div>
          <div>
            <h2>Photos</h2>
            <p>Up to {LIMITS.photos}. You can leave this out.{!me?.ai.photos && ' Photos aren’t sent to AI, so describe each one yourself on the next screen.'}</p>
            <ul className="staff-photos">
              {photos.map((p, i) => (
                <li key={p.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src(p.id)} alt={`Photo ${i + 1}`} width={p.width} height={p.height} />
                  <button type="button" className="staff-link" onClick={() => setPhotos(photos.filter((x) => x.id !== p.id))}>
                    Remove photo {i + 1}
                  </button>
                </li>
              ))}
            </ul>
            <div className="field">
              <label htmlFor="photos">Add photos</label>
              <input id="photos" type="file" accept="image/*" multiple onChange={(e) => { void addPhotos(e.target.files, photos, setPhotos); e.target.value = ''; }} />
            </div>
            <div className="button-row">
              <button type="button" className="button" disabled={!aiReady || !notes.trim() || details.length > 0 || Boolean(busy)} onClick={() => void write()}>
                Write my page with AI
              </button>
              <button type="button" className="button button--ghost" disabled={Boolean(busy)} onClick={() => void writeByHand()}>
                Write it myself
              </button>
            </div>
            <p>{aiNote} AI writes a draft only. You check it before anyone else sees it.</p>
          </div>
        </div>
      </>
    );
  }

  if (!page || !doc) return null;

  if (screen === 'done')
    return (
      <>
        <h1>Your page is published</h1>
        <p>It is on the website now, at:</p>
        <p>
          <a href={`/pages/${page.slug}/`}>
            {SITE_URL}/pages/{page.slug}/
          </a>
        </p>
        <button type="button" className="button" onClick={() => void home()}>
          Back to your pages
        </button>
      </>
    );

  const todo = problems(doc, CONTACT_EMAIL);
  const setBlock = (i: number, x: string) => words({ blocks: doc.blocks.map((b, j) => (j === i ? { ...b, x } : b)) });
  const addBlock = (t: DocBlock['t']) => words({ blocks: [...doc.blocks, { t, x: '' }] });
  const setPhoto = (i: number, patch: Partial<DocPhoto>) => words({ photos: doc.photos.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const claims = claimsIn(doc);

  return (
    <>
      {back}
      <h1>Check your page</h1>
      {status}
      <p>Tap any words to change them.</p>
      <div className="staff-two">
        <div>
          <div className="staff-canvas">
            <Editable as="h1" label="Title" value={doc.title} onChange={(title) => words({ title })} />
            {doc.blocks.map((b, i) => (
              <div className="staff-block" key={`${i}-${doc.blocks.length}-${b.t}`}>
                <Editable as={b.t === 'h' ? 'h2' : 'p'} className={b.t === 'l' ? 'staff-li' : undefined} label={`${BLOCK_NAMES[b.t]} ${i + 1}`} value={b.x} onChange={(x) => setBlock(i, x)} />
                <button type="button" className="staff-link" onClick={() => words({ blocks: doc.blocks.filter((_, j) => j !== i) })}>
                  Remove <span className="visually-hidden">{BLOCK_NAMES[b.t]} {i + 1}</span>
                </button>
              </div>
            ))}
            <div className="button-row">
              {(['p', 'h', 'l'] as const).map((t) => (
                <button key={t} type="button" className="button button--ghost" disabled={doc.blocks.length >= LIMITS.blocks} onClick={() => addBlock(t)}>
                  Add {BLOCK_NAMES[t].toLowerCase()}
                </button>
              ))}
            </div>
          </div>
          <details className="staff-preview">
            <summary>See it as it will be published</summary>
            <div inert>
              <CmsPage
                page={toPage(doc, page.slug || toSlug(doc.title))}
                media={(id) => {
                  const photo = doc.photos.find((p) => p.id === id);
                  return photo && { src: src(id), width: photo.width, height: photo.height };
                }}
              />
            </div>
          </details>
        </div>
        <div>
          <section>
            <h2>Facts to check</h2>
            {claims.length === 0 && <p>No figures, dates, names or quotes found.</p>}
            {claims.map((c) => (
              <label className="field--checkbox" key={c.key}>
                <input type="checkbox" checked={doc.ticked.includes(c.key)} onChange={(e) => change({ ticked: e.target.checked ? [...doc.ticked, c.key] : doc.ticked.filter((k) => k !== c.key) })} />
                <span>
                  {CLAIM_NAMES[c.kind] ?? c.kind}: <strong>{c.text}</strong> is right
                </span>
              </label>
            ))}
          </section>
          <section>
            <h2>Photos</h2>
            {doc.photos.map((p, i) => (
              <fieldset key={p.id}>
                <legend>Photo {i + 1}</legend>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="staff-thumb" src={src(p.id)} alt="" width={p.width} height={p.height} />
                <div className="field">
                  <label htmlFor={`alt-${p.id}`}>What it shows, for people who can’t see it</label>
                  <textarea id={`alt-${p.id}`} rows={3} maxLength={150} value={p.alt} onChange={(e) => setPhoto(i, { alt: e.target.value })} />
                </div>
                <YesNo question="Does it show people?" value={p.people} onAnswer={(people) => setPhoto(i, { people })} />
                {p.people && (
                  <div className="field">
                    <label htmlFor={`ref-${p.id}`}>Consent reference, from the signed form</label>
                    <input id={`ref-${p.id}`} type="text" maxLength={64} value={p.consentRef} onChange={(e) => setPhoto(i, { consentRef: e.target.value })} />
                  </div>
                )}
                <button type="button" className="staff-link" onClick={() => words({ photos: doc.photos.filter((x) => x.id !== p.id) })}>
                  Remove photo {i + 1}
                </button>
              </fieldset>
            ))}
            {doc.photos.length < LIMITS.photos && (
              <div className="field">
                <label htmlFor="more-photos">Add photos</label>
                <input id="more-photos" type="file" accept="image/*" multiple onChange={(e) => { void addPhotos(e.target.files, doc.photos, (next) => words({ photos: next })); e.target.value = ''; }} />
              </div>
            )}
          </section>
          <section>
            <h2>Real people</h2>
            <YesNo question="Does the page quote or describe a real person?" value={doc.story} onAnswer={(story) => change({ story })} />
            {doc.story && (
              <div className="field">
                <label htmlFor="story-ref">Consent reference, from the signed form</label>
                <input id="story-ref" type="text" maxLength={64} value={doc.storyRef} onChange={(e) => change({ storyRef: e.target.value })} />
              </div>
            )}
          </section>
          <section>
            <h2>In search results</h2>
            <div className="field">
              <label htmlFor="summary">A short summary of the page</label>
              <textarea id="summary" rows={4} maxLength={200} value={doc.summary} onChange={(e) => words({ summary: e.target.value })} />
            </div>
          </section>
          <section>
            <h2>Ask AI to change it</h2>
            <div className="field">
              <label htmlFor="ask">For example: make it shorter</label>
              <input id="ask" type="text" maxLength={LIMITS.ask} value={ask} onChange={(e) => setAsk(e.target.value)} />
            </div>
            <div className="button-row">
              <button type="button" className="button button--ghost" disabled={!aiReady || !ask.trim() || Boolean(busy)} onClick={() => void askAi()}>
                Change it
              </button>
              {undo && (
                <button type="button" className="staff-link" onClick={() => { change(undo); setUndo(null); }}>
                  Undo the AI change
                </button>
              )}
            </div>
            <p>{aiNote}</p>
          </section>
          <section>
            <h2>Publish</h2>
            <label className="field--checkbox">
              <input type="checkbox" checked={doc.noGuidance} onChange={(e) => change({ noGuidance: e.target.checked })} />
              <span>This page holds no religious guidance, fund details or policy wording</span>
            </label>
            {todo.length > 0 && (
              <ul className="staff-warn">
                {todo.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
            {refused.length > 0 && todo.length === 0 && (
              <ul className="staff-warn" role="alert">
                {refused.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
            <div className="button-row">
              <button type="button" className="button" disabled={todo.length > 0 || Boolean(busy)} onClick={() => void publish()}>
                Publish
              </button>
              <button type="button" className="button button--ghost" disabled={!dirty || Boolean(busy)} onClick={() => void work('Saving…', async () => { if (await save()) setMessage('Saved. Only editors can see your changes until you publish.'); })}>
                Save draft
              </button>
              {page.live !== null && (
                <button type="button" className="staff-link" onClick={() => { if (window.confirm('Take this page off the website?')) void act('unpublish', {}, 'The page is off the website.'); }}>
                  Take off the website
                </button>
              )}
            </div>
          </section>
          {page.versions.length > 0 && (
            <section>
              <h2>Earlier versions</h2>
              <p>Bringing one back changes the draft. Publish it to change the website.</p>
              <ul>
                {page.versions.map((v) => (
                  <li key={v.n}>
                    Version {v.n}, {new Date(v.published_at).toLocaleDateString('en-GB')}{' '}
                    <button type="button" className="staff-link" onClick={() => void act('restore', { version: v.n }, `Version ${v.n} is back in the draft.`)}>
                      Bring back <span className="visually-hidden">version {v.n}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
