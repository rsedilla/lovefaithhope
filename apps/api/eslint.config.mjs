// ESLint flat config for the API. SQL safety (SKILL.md §2.2, §15.2): a query's text is never built from pieces.
// Login separation (§4.9, §15.5): the lfh_auth pool is imported only inside src/auth, and pg only by the two
// pool modules.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'dist-test/**', 'dist-scripts/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    rules: {
      // console.* bypasses the JSON logger and its no-personal-data rules (SKILL.md §10.8).
      'no-console': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/**/*.ts', 'scripts/**/*.ts', 'test/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='query'] > TemplateLiteral[expressions.length>0]",
          message: 'SQL text must not be built from pieces: use $1 placeholders (SKILL.md §15.2).',
        },
        {
          selector: "CallExpression[callee.property.name='query'] > BinaryExpression[operator='+']",
          message: 'SQL text must not be built by joining strings: use $1 placeholders (SKILL.md §15.2).',
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/auth/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/auth/auth-db', '**/auth/auth-db.js', '**/auth/sql', '**/auth/sql.js'],
              message: 'The lfh_auth login is used only inside the auth module (SKILL.md §4.9, §15.5).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/auth/auth-db.ts', 'src/db/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'pg', message: 'Database connections come from src/db or src/auth/auth-db only (SKILL.md §4.9).', allowTypeImports: true }],
          patterns: [
            {
              group: ['**/auth/auth-db', '**/auth/auth-db.js', '**/auth/sql', '**/auth/sql.js'],
              message: 'The lfh_auth login is used only inside the auth module (SKILL.md §4.9, §15.5).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/auth/**/*.ts'],
    ignores: ['src/auth/auth-db.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'pg', message: 'Database connections come from src/db or src/auth/auth-db only (SKILL.md §4.9).', allowTypeImports: true }],
        },
      ],
    },
  },
  {
    files: ['test/**/*.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
