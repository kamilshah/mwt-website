import { render, screen } from '@testing-library/react';

// Trial site (specs/11 §5.2): the banner appears only in a build with NEXT_PUBLIC_SITE_ENV=test.
async function renderBanner(env?: string) {
  vi.resetModules();
  if (env) vi.stubEnv('NEXT_PUBLIC_SITE_ENV', env);
  const { default: TestSiteBanner } = await import('./TestSiteBanner');
  return render(<TestSiteBanner />);
}

afterEach(() => vi.unstubAllEnvs());

describe('TestSiteBanner', () => {
  it('says it is a test version and links to the live site on the trial build', async () => {
    await renderBanner('test');
    expect(screen.getByRole('complementary', { name: 'Test site notice' })).toHaveTextContent('Test version.');
    expect(screen.getByRole('complementary', { name: 'Test site notice' })).toHaveTextContent('Please don’t make real donations here.');
    expect(screen.getByRole('link', { name: 'mercywelfaretrust.com' })).toHaveAttribute('href', 'https://mercywelfaretrust.com');
  });

  it('renders nothing on previews and production', async () => {
    const { container } = await renderBanner();
    expect(container).toBeEmptyDOMElement();
  });
});
