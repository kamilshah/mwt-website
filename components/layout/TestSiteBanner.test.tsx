import { render, screen } from '@testing-library/react';
import TestSiteBanner, { isTestSiteHost } from './TestSiteBanner';

// Trial site (specs/11 §5.2): the banner is decided from the address at run time, so one build serves the trial
// site and production (specs/09 §2, manual promotion).
const atHost = (hostname: string) => vi.stubGlobal('location', { ...window.location, hostname });

afterEach(() => vi.unstubAllGlobals());

describe('TestSiteBanner', () => {
  it('says it is a test version and links to the live site on a pages.dev address', async () => {
    atHost('mwt-website-test.pages.dev');
    render(<TestSiteBanner />);
    const banner = await screen.findByRole('complementary', { name: 'Test site notice' });
    expect(banner).toHaveTextContent('Test version.');
    expect(banner).toHaveTextContent('Please don’t make real donations here.');
    expect(screen.getByRole('link', { name: 'mercywelfaretrust.com' })).toHaveAttribute('href', 'https://mercywelfaretrust.com');
  });

  it('renders nothing on the live domain', async () => {
    atHost('mercywelfaretrust.com');
    const { container } = render(<TestSiteBanner />);
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it('treats every pages.dev address as a test address and nothing else', () => {
    for (const host of ['mwt-website-test.pages.dev', 'abc123.mwt-website-test.pages.dev', 'pr-7.mwt-website-preview.pages.dev', 'MWT-WEBSITE.PAGES.DEV'])
      expect(isTestSiteHost(host)).toBe(true);
    for (const host of ['mercywelfaretrust.com', 'www.mercywelfaretrust.com', 'localhost', 'pages.dev.example.org'])
      expect(isTestSiteHost(host)).toBe(false);
  });
});
