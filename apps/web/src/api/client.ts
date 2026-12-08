import createClient from 'openapi-fetch';
import type { components, paths } from './schema';

// Typed client for /api/v1 (SKILL.md §11.7). The types in schema.d.ts are generated from
// apps/api/openapi.json by `npm run api:types`; CI fails if they are out of date.
// Same origin only: Caddy sends /api/* to the api container.
export const api = createClient<paths>({ baseUrl: '', credentials: 'same-origin', cache: 'no-store' });

export type AssessmentRequest = components['schemas']['AssessmentRequestDto'];
export type Problem = components['schemas']['ProblemDto'];
