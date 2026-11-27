# Code standards reference (WhiteBank Lending MVP)

TypeScript (strict) · NestJS + TypeORM on PostgreSQL · Next.js App Router + React + Tailwind + shadcn/ui · pnpm workspaces + Turborepo.
Exact versions live in package.json. Before using an API you are unsure of, check the installed version and read its bundled docs or changelog in node_modules/<pkg>; framework APIs change between majors.
Precedence and the core rules are in SKILL.md. This file adds detail, by section.
Rule words: MUST = never break without a written reason. SHOULD = default. AVOID = a smell; justify it if you keep it.

## 1. Naming
- Intention-revealing, pronounceable, searchable. No unclear abbreviations (`id`, `url`, `dto`, `api`, `db` are fine). No noise words (`data`, `info`, `manager`, `helper`, `util`) where a precise word exists.
- Use the domain's words, one per concept, everywhere: applicant, application, decision record, recommendation, approval, offer, booking, loan account, repayment schedule, instalment, disbursement, case event. Not `customer`/`client`/`borrower` for the same thing.
- Casing: `camelCase` variables and functions, `PascalCase` types, classes and React components, `UPPER_SNAKE_CASE` module-level constants. Files `kebab-case.ts`; React components `PascalCase.tsx`; NestJS files carry their role (`booking.service.ts`, `create-application.dto.ts`, `roles.guard.ts`).
- SQL tables and columns `snake_case`, plural tables. JSON fields `camelCase`. REST paths plural `kebab-case`. Env vars `UPPER_SNAKE_CASE`.

| Kind | Rule | Good | Bad |
|---|---|---|---|
| Collection | plural | `instalments` | `instalmentList` |
| Map | `valueByKey` | `limitByGrade` | `map1` |
| Boolean | question | `isWithinAuthority`, `hasConsent` | `authority`, `flag` |
| Function | verb phrase | `calculateSchedule()` | `schedule()` |
| Lookup | `find…` may return null, `get…` throws | `findApplicationById()` | `getApplication()` returning null |
| Converter | `to…`, `from…`, `parse…`, `format…` | `toResponse()`, `formatPeso()` | `convert()` |
| Test | the behaviour | `rejects a booking check by its maker` | `test1` |

## 2. Functions and control flow
- One thing, one level of abstraction, about 20–30 lines. Public functions first, helpers below in calling order.
- 0–2 parameters ideal, 3 acceptable, 4+ → one object. No flag arguments: split the function or pass a named option. No output parameters.
- Command–query separation: a function changes state or answers a question, not both.
- Guard clauses and early return; nesting ≤ 2; no `else` after `return`/`throw`; no nested ternaries.
- Name complex conditions (`const isAboveAuthority = …`). `===` always. `??` and `?.` over `||` and `&&` chains.
- Explicit return types on exported functions. One return type per function.
- Always `await` or return promises (no floating promises). Independent async work runs in parallel (`Promise.all`).
- Pure functions for rules (decision engine, schedule maths, status transitions). Inject the clock and id generator.

## 3. Enums, constants and the status machine
- No magic values. Statuses, roles, reason codes, error codes and event names are constants.
- TypeScript closed sets: an `as const` object plus a derived union type. No numeric enums, no `const enum`.
  ```ts
  export const ApplicationStatus = { Draft: 'draft', Referred: 'referred', Approved: 'approved' } as const;
  export type ApplicationStatus = (typeof ApplicationStatus)[keyof typeof ApplicationStatus];
  ```
- Persist string values, never ordinals. In Postgres use a TypeORM enum column or a `CHECK` constraint that matches the code.
- Exhaustive `switch` with `assertNever(value: never)`, or `Record<Union, T>` lookup maps.
- Allowed transitions live in one place (one transition table and one function), never in scattered `if`s.
- Constants sit next to the code that owns them. Values that vary by environment come from config, not constants.

## 4. Types, money and dates
- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `forceConsistentCasingInFileNames`. Path aliases over `../../../`.
- No `any`, `as unknown as`, `@ts-ignore` or `!` without a comment. Use `unknown` and narrow. `import type` for types. `satisfies` for config objects.
- Make illegal states unrepresentable: discriminated unions over bags of optional fields; value objects for `Money` and IDs.
- Separate shapes by layer: request DTO ≠ entity ≠ response DTO. Never return a TypeORM entity to the client.
- Money follows ADR-001: Postgres `numeric`, decimal.js in code through the shared money helper, decimal strings in JSON, rounding exactly as ADR-001 says. Never `number` for money.
- Dates: store and compute in UTC, ISO 8601 in the API, display in `Asia/Manila` with `Intl.DateTimeFormat`.
- Return empty arrays, not `null`, for collections. `readonly` inputs; don't mutate arguments.

## 5. Errors and logging
- Specific domain errors (`AuthorityExceededError`, `InvalidTransitionError`) that subclass `Error`, set `name` and keep `{ cause }`. No bare strings, no `Error('fail')`.
- Never swallow: handle, wrap with context, or let it propagate. In `catch (error)`, narrow `unknown` before use.
- Domain code never knows HTTP. One global NestJS exception filter maps domain errors to RFC 9457 problem details (`type`, `title`, `status`, `detail`, `instance`, plus a stable `code`): invalid input 422, illegal state change 409, missing role or authority 403, not found 404.
- Messages are specific and safe: what failed and the case id, never personal data, SQL or stack traces.
- Retry only transient failures of idempotent operations, bounded.
- Logging: NestJS `Logger` with a context per class, constant message plus fields, a correlation id on every request. Never log secrets, tokens, names, government IDs, income or account numbers.

## 6. Architecture in this monorepo
Placement follows the "Where to edit" table in AGENTS.md. Inside it:
```
packages/base/src/<feature>/      domain/ (pure rules, types, errors) · <feature>.service.ts · <feature>.entity.ts · dto/ · <feature>.module.ts
packages/base/src/migrations/     TypeORM migrations
packages/contracts/src/           port interfaces + injection tokens (CreditBureauPort, CoreBankingPort, …)
apps/api/src/adapters/<service>/  simulated adapters that implement the ports, with outage/timeout switches
apps/api/src/                     main.ts (composition root), controllers, global pipes/filters/guards
```
- Dependencies point inward. Pure rule code (`domain/`) imports no NestJS, TypeORM or HTTP and is unit-tested directly.
- Scale to the task: TypeORM entities double as the persistence model; add separate domain objects only where rules live (money, decision, status machine). Over-engineering scores as badly as spaghetti.
- One feature = one Nest module; export only what others need; no `forwardRef` (a cycle means wrong boundaries); no cross-feature imports of internals.
- Composition root wires adapters to ports; nothing else `new`s infrastructure.
- API request/response types shared with the web apps live in framework-free files in packages/core.

## 7. API design
- Plural nouns, HTTP methods for CRUD; real actions as sub-resources: `POST /applications/{id}/submit`, `/recommendation`, `/approval`, `/booking`, `/booking/check`.
- Status codes as section 5; 201 with `Location` on create; never 200 with `{ success: false }`.
- Validate every input; return all field errors at once in the problem details `errors[]`.
- `Idempotency-Key` header on submit, approve, book and disburse. Lists paginate with a max page size.
- Swagger decorators on every controller and DTO, served at `/docs`.

## 8. Persistence (TypeORM)
- Every schema change is a new migration; never edit a committed one; `synchronize: false` everywhere except throwaway tests.
- Constraints in the database too: NOT NULL, FK, UNIQUE (one decision record per decision, one loan account per application, one disbursement per booking), CHECK.
- Multi-step writes in one transaction (`DataSource.transaction`), kept short. State changes lock the row (`pessimistic_write`) or use a `@VersionColumn`.
- Parameterised queries only; no string-built SQL. Avoid N+1 with relations or joins. Index foreign keys and lookup columns.
- Repository methods named by intent: `findOpenByApplicantAndProduct()`. Seeders produce synthetic data only.

## 9. NestJS
- `main.ts`: global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, errorHttpStatusCode: 422 })`, the problem-details filter, `enableShutdownHooks()`, global prefix `api`.
- Controllers are thin: DTO in, one service call, response DTO out. No TypeORM calls or business `if`s in controllers.
- DTOs use class-validator (`@IsDecimal()` for money strings, `@IsIn(...)` for closed sets, `@Min`/`@Max`). `ParseUUIDPipe` on ids.
- Cross-cutting in the right primitive: authentication → guard; roles → guard + `@Roles()`; record-level and authority checks → in the service, inside the transaction; error mapping → filter.
- Constructor injection with `private readonly`; ports injected by token.
- `@nestjs/throttler` on sign-in and on repeatable actions.

## 10. Next.js (App Router)
- Check the installed Next.js version's docs for what changes between majors: request APIs (`params`, `searchParams`, `cookies()`, `headers()`), the request-interception file, and caching defaults. Keep request interception light and re-check authorization where data is read.
- Server Components by default; `'use client'` only on the smallest interactive leaf.
- One typed API client module per app (base URL from env, auth, problem details → typed errors). No `fetch` scattered in components.
- Server Actions are public endpoints: validate with Zod, check the session, return `{ ok: true, data } | { ok: false, fieldErrors }`.
- Every data route has `loading.tsx`, `error.tsx` and, where relevant, `not-found.tsx`. Every view has loading, empty, error and success states.
- Forms: react-hook-form + Zod schema, inline field errors, submit disabled while pending (prevents double submit), confirm dialog before consequential actions.
- Components: one per file, typed props, named exports (default only where Next requires it), no business logic in JSX. Tailwind tokens and shadcn/ui components; `cn()` for conditional classes.
- Accessibility: semantic elements, labelled inputs, focus states, keyboard support, usable at phone width. Never `dangerouslySetInnerHTML` with user data. Nothing secret in `NEXT_PUBLIC_*`.

## 11. Testing
- API: Jest. Unit tests for pure rules; integration and e2e tests with `Test.createTestingModule`, supertest and a real Postgres (Docker). Web: Vitest + Testing Library (query by role and label). Browser e2e: Playwright, once approved.
- Cover the happy path, invalid input, unauthorized role, wrong stage, maker = checker, authority breach, duplicate and concurrent requests, a simulated outage, and money to the centavo.
- Arrange–act–assert; one behaviour per test; names read as specs; table-driven with `it.each`.
- Fakes at the ports (in-memory adapters), not deep mock chains. No real clock, network or randomness: inject them.
- Assert specific values and error codes, not just "called" or truthy.

## 12. Security
- Every route authenticated by default; role and record checked on every read and write; deny by default.
- Passwords hashed (argon2 or bcrypt), never logged. Secrets only from env; `.env.example` with no values; config validated at startup.
- No personal data in URLs, logs, errors or client storage. Responses expose only the fields the role needs.
- CORS allow-list, CSRF protection for cookie sessions, rate limits on sign-in.
- Simulated adapters never touch the network.

## 13. Tooling and dependencies
- pnpm only; the lockfile is never edited by hand. Scripts per package: `dev`, `build`, `lint`, `test`, `typecheck` (and `migrate`, `seed` in the API), run through turbo.
- ESLint with typescript-eslint type-checked rules: `no-explicit-any`, `no-floating-promises`, `no-misused-promises`, `switch-exhaustiveness-check`, `consistent-type-imports`, `eqeqeq`, `no-console`; React hooks rules in the web apps. Zero warnings.
- The reference stack is the approved set. Ask before adding anything else, including Prettier, helmet, `@nestjs/config`, an auth library, TanStack Query, MSW or Playwright.

## 14. Review: checklist and smells
Before handing over: every Scenario met and tested · lint, types and tests clean · no `console.log`, `debugger`, dead or commented-out code, unused imports · no magic values · names follow section 1 · errors per section 5 · inputs validated at the boundary · no secrets · no N+1 · same patterns for the same problems.

| Smell | Fix |
|---|---|
| Function > ~30 lines or 4+ params | extract function / parameter object |
| `Manager`/`Util` god class | split by responsibility |
| Money as `number`, status as free string | ADR-001 money type, `as const` set |
| Same `switch` in several places | lookup map or one transition table |
| Business `if` in a controller or JSX | move to the service or a pure rule |
| Flag argument, deep nesting | split function, guard clauses |
| Comment explaining confusing code | rename or extract, then delete the comment |
| Unused hook, option or abstract layer | delete (YAGNI) |
| `get`/`fetch`/`load` for one idea | one verb everywhere |
