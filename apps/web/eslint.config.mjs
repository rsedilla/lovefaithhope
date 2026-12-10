// ESLint flat config for the public site (Next.js 16 no longer ships `next lint`).
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  ...nextVitals,
  ...nextTs,
  {
    ignores: ['.next/**', 'out/**', 'out-production/**', '.sw-build/**', 'node_modules/**', 'playwright-report/**', 'test-results/**', 'next-env.d.ts'],
  },
  {
    rules: {
      // The logo and icons are pre-sized files; a static export has no image optimizer.
      '@next/next/no-img-element': 'off',
      // Nothing personal may reach the console in the browser either (SKILL.md §10.8).
      'no-console': 'error',
    },
  },
];

export default config;
