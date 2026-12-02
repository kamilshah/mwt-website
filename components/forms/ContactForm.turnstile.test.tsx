import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// Synthetic values only; the address is assembled at runtime.
const VISITOR_EMAIL = ['visitor', 'example.org'].join('@');

describe('ContactForm with Turnstile switched on', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key');
    // Stand-in for Cloudflare's script: renders immediately and hands back a token.
    window.turnstile = {
      render: (_el, opts) => {
        setTimeout(() => (opts.callback as (t: string) => void)('token-abc'), 0);
        return 'w1';
      },
      reset: vi.fn(),
      remove: vi.fn(),
    };
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    delete window.turnstile;
  });

  it('sends the Turnstile token with the message and resets the widget afterwards', async () => {
    const { default: ContactForm } = await import('./ContactForm');
    const post = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 })));
    render(<ContactForm post={post} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'A Visitor' } });
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: VISITOR_EMAIL } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'A question about Gift Aid.' } });
    fireEvent.change(screen.getByLabelText(/twenty-five plus three/i), { target: { value: '28' } });
    await waitFor(() => expect(post).not.toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 5));
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [, init] = post.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).turnstileToken).toBe('token-abc');
    await waitFor(() => expect(window.turnstile?.reset).toHaveBeenCalled());
  });

  it('asks the visitor to complete the check before sending', async () => {
    window.turnstile = { render: () => 'w1', reset: vi.fn(), remove: vi.fn() }; // never produces a token
    const { default: ContactForm } = await import('./ContactForm');
    const post = vi.fn();
    render(<ContactForm post={post} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'A Visitor' } });
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: VISITOR_EMAIL } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'A question about Gift Aid.' } });
    fireEvent.change(screen.getByLabelText(/twenty-five plus three/i), { target: { value: '28' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Please complete the verification check.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
});
