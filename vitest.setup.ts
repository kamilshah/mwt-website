import '@testing-library/jest-dom/vitest';

// Component tests choose their own build-time settings (vi.stubEnv). The trial deploy runs them with the site's real
// ones in the environment (.github/workflows/deploy-test.yml), which switched the spam check on under tests that
// expect it off (T-115).
for (const name of Object.keys(process.env)) if (name.startsWith('NEXT_PUBLIC_')) delete process.env[name];
