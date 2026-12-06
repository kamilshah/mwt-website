import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SAMPLE_POSTCODE } from '../../tests/helpers/privacy-samples.mjs';
import { DECLARATION } from '@/lib/giftaid/declaration';
import { installFakeTurnstile } from '../../tests/helpers/fake-turnstile';

// T-042: Gift Aid declaration form. Synthetic values only; the address is assembled at runtime.
const DONOR_EMAIL = ['donor', 'example.org'].join('@');

async function renderForm(response: { status: number; body: unknown }, { token = true } = {}) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key');
  const { tokenIssued } = installFakeTurnstile({ token });
  const { default: GiftAidForm } = await import('./GiftAidForm');
  const post = vi.fn(() => Promise.resolve(new Response(JSON.stringify(response.body), { status: response.status })));
  render(<GiftAidForm post={post} />);
  // Wait for the widget's token before the test submits (T-076). Without a token there is nothing to wait for.
  if (token) await tokenIssued();
  return post;
}

function fill() {
  const values: Record<string, string> = {
    'First name': 'Aisha',
    Surname: 'Khan',
    'House name or number': 'Rose Cottage',
    Street: 'Example Lane',
    'Town or city': 'Example Town',
    Postcode: SAMPLE_POSTCODE,
    'Email address (for your confirmation)': DONOR_EMAIL,
  };
  for (const [label, value] of Object.entries(values)) fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

afterEach(() => {
  vi.unstubAllEnvs();
  delete window.turnstile;
});

describe('GiftAidForm', () => {
  it('shows the declaration wording as the label of the required tick box', async () => {
    await renderForm({ status: 200, body: {} });
    expect(screen.getByRole('checkbox', { name: DECLARATION })).not.toBeChecked();
    expect(screen.getByText(/4 years from your last donation/)).toBeInTheDocument();
  });

  it('lists every problem and sends nothing until the form is complete and the box is ticked', async () => {
    const post = await renderForm({ status: 200, body: {} });
    fireEvent.click(screen.getByRole('button', { name: 'Make my Gift Aid declaration' }));
    const summary = await screen.findByRole('alert');
    expect(summary).toHaveTextContent('Enter your first name.');
    expect(summary).toHaveTextContent('Enter a UK postcode in the correct format.');
    expect(summary).toHaveTextContent('Tick the box to make your Gift Aid declaration.');
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Make my Gift Aid declaration' }));
    expect(await screen.findByText('Tick the box to make your Gift Aid declaration.', { selector: 'li a' })).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('sends the declaration with the spam-check token and shows the reference', async () => {
    const post = await renderForm({ status: 200, body: { ok: true, reference: 'GA-0a1b2c3d', confirmationSent: true } });
    fill();
    fireEvent.click(screen.getByRole('checkbox', { name: DECLARATION }));
    fireEvent.click(screen.getByRole('button', { name: 'Make my Gift Aid declaration' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [url, init] = post.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/gift-aid');
    const sent = JSON.parse(String(init.body));
    expect(sent).toMatchObject({ firstName: 'Aisha', declaration: true, turnstileToken: 'token-abc' });
    expect(await screen.findByText('GA-0a1b2c3d')).toBeInTheDocument();
    expect(screen.getByText(/emailed you a confirmation/)).toBeInTheDocument();
  });

  it('asks for the verification check before sending', async () => {
    const post = await renderForm({ status: 200, body: {} }, { token: false });
    fill();
    fireEvent.click(screen.getByRole('checkbox', { name: DECLARATION }));
    fireEvent.click(screen.getByRole('button', { name: 'Make my Gift Aid declaration' }));
    expect(await screen.findByText('Please complete the verification check.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('renders the check with the Gift Aid form action (T-045)', async () => {
    await renderForm({ status: 200, body: {} });
    const render$ = vi.spyOn(window.turnstile!, 'render');
    vi.resetModules();
    const { default: GiftAidForm } = await import('./GiftAidForm');
    render(<GiftAidForm post={vi.fn()} />);
    await waitFor(() => expect(render$).toHaveBeenCalled());
    expect((render$.mock.calls[0] as unknown as [HTMLElement, Record<string, unknown>])[1].action).toBe('gift-aid');
  });

  it('asks the donor to redo the check when the server says it expired (T-045)', async () => {
    const post = await renderForm({ status: 403, body: { ok: false, code: 'verification', error: 'x' } });
    fill();
    fireEvent.click(screen.getByRole('checkbox', { name: DECLARATION }));
    fireEvent.click(screen.getByRole('button', { name: 'Make my Gift Aid declaration' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/The verification check expired or did not work/)).toBeInTheDocument();
  });
});

