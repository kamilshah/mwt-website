import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// T-011 / T-012: build-time switches for "Email me a copy" and the stored-queries notice.
const VISITOR_EMAIL = ['visitor', 'example.org'].join('@');

async function renderForm(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  window.turnstile = {
    render: (_el, opts) => {
      setTimeout(() => (opts.callback as (t: string) => void)('token-abc'), 0);
      return 'w1';
    },
    reset: vi.fn(),
    remove: vi.fn(),
  };
  const { default: ContactForm } = await import('./ContactForm');
  const post = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 })));
  render(<ContactForm post={post} />);
  return post;
}

afterEach(() => {
  vi.unstubAllEnvs();
  delete window.turnstile;
});

describe('ContactForm "Email me a copy"', () => {
  it('is hidden unless switched on and the spam check is on', async () => {
    await renderForm({ NEXT_PUBLIC_CONTACT_COPY_ENABLED: 'true' });
    expect(screen.queryByLabelText('Email me a copy of my message')).toBeNull();
  });

  it('sends sendCopy only when ticked', async () => {
    const post = await renderForm({ NEXT_PUBLIC_CONTACT_COPY_ENABLED: 'true', NEXT_PUBLIC_TURNSTILE_SITE_KEY: 'k' });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'A Visitor' } });
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: VISITOR_EMAIL } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'A question about Gift Aid.' } });
    fireEvent.change(screen.getByLabelText(/twenty five plus three/i), { target: { value: '28' } });
    fireEvent.click(screen.getByLabelText('Email me a copy of my message'));
    await new Promise((r) => setTimeout(r, 5));
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [, init] = post.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).sendCopy).toBe(true);
  });
});

describe('ContactForm privacy notice', () => {
  it('says nothing is stored by default', async () => {
    await renderForm({});
    expect(screen.getByText(/does not store or log what you type/)).toBeInTheDocument();
  });

  it('says queries are kept for 12 months when the Sheet is on', async () => {
    await renderForm({ NEXT_PUBLIC_QUERIES_STORED: 'true' });
    expect(screen.getByText(/kept in our secure records for 12 months/)).toBeInTheDocument();
    expect(screen.queryByText(/does not store or log/)).toBeNull();
  });
});
