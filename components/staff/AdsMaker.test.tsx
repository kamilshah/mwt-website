// T-129 / REQ-ADS-003: the staff ads screens, with a stand-in for the server.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AdsDoc } from '@/lib/staff/ads/doc';
import AdsMaker from './AdsMaker';

const group = (name: string) => ({ name, headlines: [`${name} Online`, 'Support Families', 'Mercy Welfare Trust'], descriptions: ['Give online to help people in need.', 'Choose the cause you support.'], keywords: ['give sadaqah'] });
const doc: AdsDoc = { name: 'Test ads', page: 'sadaqah', budget: '30', groups: [group('Give'), group('Donate')], ticked: [], compared: true, noGuidance: true };
const saved = (extra: object = {}) => ({ ok: true, id: 'ad_1', rev: 2, status: 'waiting', note: '', doc, log: [], mayApprove: false, ...extra });
const calls: { url: string; method: string; body: unknown }[] = [];
let answers: Record<string, unknown> = {};

beforeEach(() => {
  calls.length = 0;
  window.scrollTo = vi.fn();
  answers = {
    me: { ok: true, ai: { limit: 200, used: 3, ready: true } },
    ads: { ok: true, role: 'approver', upload: 'test', ads: [{ id: 'ad_1', name: 'Test ads', budget: '30', status: 'waiting', at: '2027-01-01T12:00:00Z', mayApprove: true }] },
    'ads/ad_1': saved(),
  };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return Response.json(answers[url.replace('/api/staff/', '')] ?? { ok: false, error: 'Not found.' });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Open Test ads' }));

it('shows the approve button only to someone who may approve these ads', async () => {
  render(<AdsMaker />);
  await open();
  await screen.findByText(/another approver has to decide/);
  expect(screen.queryByRole('button', { name: /Approve and upload/ })).toBeNull();
});

it('shows an approver everything that will be uploaded', async () => {
  answers['ads/ad_1'] = saved({ mayApprove: true });
  render(<AdsMaker />);
  await open();
  await screen.findByRole('button', { name: /Approve and upload/ });
  for (const text of ['USD 30 a day', 'Give Online', 'Donate Online', 'Choose the cause you support.']) expect(screen.getAllByText(text).length).toBeGreaterThan(0);
});

it('can’t send ads with a problem, and says what it is', async () => {
  answers['ads/ad_1'] = saved({ status: 'draft' });
  render(<AdsMaker />);
  await open();
  const send = await screen.findByRole('button', { name: 'Send for approval' });
  expect(send).toBeEnabled();
  fireEvent.change(screen.getAllByLabelText('Headline 1')[0]!, { target: { value: 'This headline is much too long for Google' } });
  expect(send).toBeDisabled();
  expect(screen.getByText(/headline 1 is 11 characters too long/)).toBeInTheDocument();
  // Changed words have to be compared with the page again.
  expect(screen.getByText(/Confirm that the ads say nothing/)).toBeInTheDocument();
});

it('uploads once after Google’s sign-in, and takes the code out of the address', async () => {
  window.history.replaceState(null, '', '/staff/ads/?state=s1&code=c1');
  answers['ads/upload'] = saved({ status: 'uploaded', running: 200 });
  render(<AdsMaker />);
  await screen.findByRole('heading', { name: 'Uploaded, and paused' });
  expect(window.location.search).toBe('');
  expect(calls.filter((c) => c.url.endsWith('ads/upload'))).toEqual([{ url: '/api/staff/ads/upload', method: 'POST', body: { state: 's1', code: 'c1' } }]);
  expect(screen.getByText(/USD 230/)).toBeInTheDocument();
});

it('never says an upload is paused when reading it back found a problem', async () => {
  answers['ads/ad_1'] = saved({ status: 'uploaded', note: 'IT MAY NOT BE PAUSED' });
  render(<AdsMaker />);
  await open();
  await screen.findByRole('heading', { name: 'Uploaded, but check it now' });
  expect(screen.getByText(/IT MAY NOT BE PAUSED/)).toBeInTheDocument();
  expect(screen.queryByText(/isn’t shown to anyone/)).toBeNull();
});

it('says who confirmed it, and keeps the warning, after an unclear upload was found', async () => {
  answers['ads/ad_1'] = saved({ status: 'uploaded', note: 'IT MAY NOT BE PAUSED', log: [{ action: 'found', note: '', at: '2027-01-01T12:00:00Z', you: false }] });
  render(<AdsMaker />);
  await open();
  await screen.findByRole('heading', { name: 'In Google Ads' });
  expect(screen.getByText(/An approver then looked/)).toBeInTheDocument();
  expect(screen.getByText(/IT MAY NOT BE PAUSED/)).toBeInTheDocument();
  expect(screen.queryByText(/isn’t shown to anyone/)).toBeNull();
});

it('explains a sign-in that was cancelled, and shows the ads again', async () => {
  window.history.replaceState(null, '', '/staff/ads/?state=s1&error=access_denied');
  answers['ads/upload'] = { ok: false, error: 'You didn’t finish signing in to Google, so nothing was uploaded.', id: 'ad_1' };
  render(<AdsMaker />);
  expect(await screen.findByText(/didn’t finish signing in/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Test ads' })).toBeInTheDocument();
});
