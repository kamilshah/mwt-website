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
      // Median of 3 runs: total blocking time varies a lot between runs on shared CI machines
      // (measured 99–222 ms locally for the same build), so 2 runs let one slow run fail the budget.
      numberOfRuns: 3,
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
