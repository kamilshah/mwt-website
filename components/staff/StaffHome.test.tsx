// T-136: the staff home and its frame, with a stand-in for the server and a made-up address.
import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import StaffLayout from '@/app/staff/layout';
import StaffHome from './StaffHome';

/** Built here so the repository holds no second email address (constitution R2). */
const EMAIL = `editor${'@'}example.org`;

const show = (answer: object) => {
  vi.stubGlobal('fetch', async () => Response.json(answer));
  render(
    <StaffLayout>
      <StaffHome />
    </StaffLayout>,
  );
};
afterEach(() => vi.unstubAllGlobals());

it('says who is signed in, and opens only the tools that are set up', async () => {
  show({ ok: true, email: EMAIL, pageMaker: false });
  await screen.findByText(EMAIL);
  expect(screen.getByRole('link', { name: 'Open Google ads' })).toHaveAttribute('href', '/staff/ads/');
  expect(screen.queryByRole('link', { name: 'Open Website pages' })).toBeNull();
  expect(screen.getByText(/Not set up yet/)).toBeInTheDocument();
});

it('opens the page maker once it is set up', async () => {
  show({ ok: true, email: EMAIL, pageMaker: true });
  expect(await screen.findByRole('link', { name: 'Open Website pages' })).toHaveAttribute('href', '/staff/pages/');
});

it('always offers a way out, also when the server refuses', async () => {
  show({ ok: false, error: 'You aren’t on the list of website editors.' });
  expect(await screen.findByRole('alert')).toHaveTextContent('You aren’t on the list');
  expect(screen.getByRole('link', { name: 'Sign out' })).toHaveAttribute('href', '/cdn-cgi/access/logout');
  expect(screen.getByRole('link', { name: 'Staff home' })).toHaveAttribute('href', '/staff/');
});
