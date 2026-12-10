// ESLint flat config for the API. SQL safety (SKILL.md §2.2, §15.2): a query's text is never built from pieces.
// Login separation (§4.9, §15.5): the lfh_auth pool is imported only inside src/auth, the lfh_worker pool only
// inside src/notifications, and pg only by the pool modules.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const PG = {
  name: 'pg',
  message: 'Database connections come from src/db or src/auth/auth-db only (SKILL.md §4.9).',
  allowTypeImports: true,
};
const AUTH_ONLY = {
  group: ['**/auth/auth-db', '**/auth/auth-db.js', '**/auth/sql', '**/auth/sql.js'],
  message: 'The lfh_auth login is used only inside the auth module (SKILL.md §4.9, §15.5).',
};
const WORKER_ONLY = {
  group: [
    '**/notifications/worker-db',
    '**/notifications/worker-db.js',
    '**/notifications/outbox.sql',
    '**/notifications/outbox.sql.js',
  ],
  message: 'The lfh_worker login is used only inside the notifications module (SKILL.md §4.9, §15.5).',
};

// SQL safety (§15.2): a query's text is never built from pieces.
const SQL_TEXT = [
  {
    selector: "CallExpression[callee.property.name='query'] > TemplateLiteral[expressions.length>0]",
    message: 'SQL text must not be built from pieces: use $1 placeholders (SKILL.md §15.2).',
  },
  {
    selector: "CallExpression[callee.property.name='query'] > BinaryExpression[operator='+']",
    message: 'SQL text must not be built by joining strings: use $1 placeholders (SKILL.md §15.2).',
  },
];
// Which module may open a pool on which login (§4.9, §15.5): createPool names its login as a plain string,
// 'lfh_worker' only in notifications/worker-db.ts and 'lfh_auth' only in auth/auth-db.ts.
const LOGIN_IS_A_LITERAL = {
  selector: "CallExpression[callee.name='createPool'][arguments.1.type!='Literal']",
  message: 'createPool names its login as a plain string, so lint can check who opens which pool (SKILL.md §4.9).',
};
const NO_WORKER_POOL = {
  selector: "CallExpression[callee.name='createPool'] > Literal[value='lfh_worker']",
  message: 'Only src/notifications/worker-db.ts opens a pool on lfh_worker (SKILL.md §4.9, §15.5).',
};
const NO_AUTH_POOL = {
  selector: "CallExpression[callee.name='createPool'] > Literal[value='lfh_auth']",
  message: 'Only src/auth/auth-db.ts opens a pool on lfh_auth (SKILL.md §4.9, §15.5).',
};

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
      'no-restricted-syntax': ['error', ...SQL_TEXT],
    },
  },
  // The same rule again for src, with the pool-login checks added (the last matching block sets the rule).
  {
    files: ['src/**/*.ts'],
    ignores: ['src/notifications/worker-db.ts', 'src/auth/auth-db.ts'],
    rules: { 'no-restricted-syntax': ['error', ...SQL_TEXT, LOGIN_IS_A_LITERAL, NO_WORKER_POOL, NO_AUTH_POOL] },
  },
  {
    files: ['src/notifications/worker-db.ts'],
    rules: { 'no-restricted-syntax': ['error', ...SQL_TEXT, LOGIN_IS_A_LITERAL, NO_AUTH_POOL] },
  },
  {
    files: ['src/auth/auth-db.ts'],
    rules: { 'no-restricted-syntax': ['error', ...SQL_TEXT, LOGIN_IS_A_LITERAL, NO_WORKER_POOL] },
  },
  // Which file may import what (flat config: for one file, the last matching block sets the rule, so the five
  // blocks below never overlap).
  {
    files: ['src/**/*.ts'],
    ignores: ['src/auth/**', 'src/db/**', 'src/notifications/**'],
    rules: { 'no-restricted-imports': ['error', { paths: [PG], patterns: [AUTH_ONLY, WORKER_ONLY] }] },
  },
  {
    files: ['src/db/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [AUTH_ONLY, WORKER_ONLY] }] },
  },
  {
    files: ['src/auth/**/*.ts'],
    ignores: ['src/auth/auth-db.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: [PG], patterns: [WORKER_ONLY] }] },
  },
  {
    files: ['src/auth/auth-db.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [WORKER_ONLY] }] },
  },
  {
    files: ['src/notifications/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: [PG], patterns: [AUTH_ONLY] }] },
  },
  {
    files: ['test/**/*.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
