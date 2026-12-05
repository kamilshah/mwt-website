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

  // T-045: the widget names this form, and failures are explained with a way to retry.
  async function fillIn() {
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'A Visitor' } });
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: VISITOR_EMAIL } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'A question about Gift Aid.' } });
    fireEvent.change(screen.getByLabelText(/twenty-five plus three/i), { target: { value: '28' } });
    await new Promise((r) => setTimeout(r, 5));
  }

  it('renders the check with the contact form action', async () => {
    const render$ = vi.spyOn(window.turnstile!, 'render');
    const { default: ContactForm } = await import('./ContactForm');
    render(<ContactForm post={vi.fn()} />);
    await waitFor(() => expect(render$).toHaveBeenCalled());
    expect((render$.mock.calls[0] as unknown as [HTMLElement, Record<string, unknown>])[1].action).toBe('contact');
  });

  it('explains when the check fails to work and lets the visitor try again', async () => {
    let calls = 0;
    window.turnstile!.render = vi.fn((_el, opts) => {
      calls += 1;
      if (calls === 1) setTimeout(() => (opts['error-callback'] as () => void)(), 0);
      return `w${calls}`;
    });
    const { default: ContactForm } = await import('./ContactForm');
    render(<ContactForm post={vi.fn()} />);
    const alert = await screen.findByText('The verification check could not load. Check your connection, then try it again.');
    expect(alert.closest('[role="alert"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try the check again' }));
    await waitFor(() => expect(calls).toBe(2));
    expect(screen.queryByRole('button', { name: 'Try the check again' })).toBeNull();
  });

  it("explains when Cloudflare's script can't be loaded at all", async () => {
    delete window.turnstile;
    const { default: ContactForm } = await import('./ContactForm');
    render(<ContactForm post={vi.fn()} />);
    const script = await waitFor(() => {
      const el = document.head.querySelector('script[src*="challenges.cloudflare.com"]');
      expect(el).not.toBeNull();
      return el as HTMLScriptElement;
    });
    script.dispatchEvent(new Event('error'));
    expect(await screen.findByRole('button', { name: 'Try the check again' })).toBeInTheDocument();
    script.remove();
  });

  it('asks the visitor to redo the check when the server says it expired', async () => {
    const { default: ContactForm } = await import('./ContactForm');
    const post = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ ok: false, code: 'verification', error: 'x' }), { status: 403 })),
    );
    render(<ContactForm post={post} />);
    await fillIn();
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/The verification check expired or did not work/)).toBeInTheDocument();
    expect(screen.queryByText(/could not send your message/)).toBeNull();
    await waitFor(() => expect(window.turnstile?.reset).toHaveBeenCalled());
  });
});

