// T-020: Lighthouse CI against the built static site (dist/), mobile emulation (Lighthouse default).
// Budgets from specs/constitution.md §4: performance ≥ 0.9 and LCP ≤ 2.5 s fail the check;
// accessibility, SEO and best practices below 0.9 are reported as warnings.
module.exports = {
  ci: {
    collect: {
      staticDistDir: './dist',
      url: [
        'http://localhost/',
        'http://localhost/donate/',
        'http://localhost/product/zakat/',
        'http://localhost/contact-us/',
        'http://localhost/about-us/',
      ],
      numberOfRuns: 2,
      settings: { chromeFlags: '--headless=new --no-sandbox' },
    },
    assert: {
      assertions: {
        'categories:performance': ['error', { minScore: 0.9, aggregationMethod: 'median-run' }],
        'largest-contentful-paint': ['error', { maxNumericValue: 2500, aggregationMethod: 'median-run' }],
        'categories:accessibility': ['warn', { minScore: 0.9 }],
        'categories:seo': ['warn', { minScore: 0.9 }],
        'categories:best-practices': ['warn', { minScore: 0.9 }],
      },
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports' },
  },
};
