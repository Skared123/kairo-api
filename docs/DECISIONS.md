# Technical decisions

One entry per decision: the context, the options considered, what was chosen and why, and what it costs.
Entries are never rewritten; a decision that changes gets a new entry that supersedes the old one, and only the
old entry's status line changes to point at its replacement.

---

## 001. Stack: PostgreSQL, NestJS, Next.js

- **Date:** 2026-11-18
- **Status:** Accepted

**Context.** Kairo needs relational data (users → jobs → contacts → messages), a long-running backend for
scheduled jobs (the Radar), and a web UI. It is also a portfolio piece for fullstack TypeScript roles.

**Options.**
- PostgreSQL vs. SQLite. SQLite needs no server, but Postgres offers real constraints, `jsonb` for AI output
  whose shape evolves, and `pg_trgm` for fuzzy duplicate detection.
- NestJS vs. Next.js alone (Route Handlers, Server Actions). Next alone is enough for a small app, but keeps
  backend logic inside the frontend framework and is a poor fit for scheduled jobs.
- Next.js vs. React with Vite. Vite is simpler for a private dashboard; Next is what fullstack roles ask for.

**Decision.** PostgreSQL, NestJS for the API, Next.js for the UI.

**Consequences.**
- Two applications to run and, later, to deploy.
- Next.js is UI only: all business logic and data access live in the API. No Server Actions or Route Handlers
  that touch the database.
- Database rules (constraints, foreign keys, checks) are enforced in Postgres, not only in application code.

---

## 002. Repository visibility: private until v0.2

- **Date:** 2026-11-18
- **Status:** Accepted

**Context.** v0.1 only ships accounts and login; the first version worth showing is v0.2 (accounts and jobs).

**Options.** Public from the first commit, so the whole process is visible; or private until there is something
usable to show.

**Decision.** Private until v0.2 ships, then public. The full commit history stays when visibility changes.

**Consequences.** Security does not depend on the code being private: secrets live in `.env`, which is never
committed.

---

## 003. Separate repositories for the API and the web app

- **Date:** 2026-11-18
- **Status:** Accepted

**Context.** The API and the web app could live in one monorepo (pnpm workspaces with a shared package) or in
separate repositories.

**Options.**
- Monorepo: shared types and schemas through a workspace package, one change and one commit across both sides.
- Separate repositories: independent history, CI and deployment for each side, clear boundaries.
- With separate repositories, product-wide docs either live in a third "hub" repo or in the API repo. A hub is a
  neutral home for docs, but it is one more repo to maintain and every session in a code repo has to read files
  from outside it.

**Decision.** Separate repositories, always, and only two:

| Repo | Contents |
|---|---|
| `kairo-api` | NestJS API, PostgreSQL (Docker Compose for local development), migrations, and the product-wide docs (`docs/IDEA.md`, `docs/DECISIONS.md`) |
| `kairo-web` | Next.js web app. Its README links to the docs in `kairo-api` |

The two are cloned side by side under the same parent folder.

**Consequences.**
- Types cannot be imported across repos. The API publishes an OpenAPI spec and the web app generates its types
  from it (for example with `openapi-typescript`). This shapes the validation decision.
- A change that touches both sides takes two coordinated commits: API first, then regenerate types in the web app.
- Each repo has its own CI and its own `dev` command.

---

## 004. ORM: TypeORM 1.x

- **Date:** 2026-11-18
- **Status:** Accepted

**Context.** The API needs an ORM for PostgreSQL that works well with NestJS, keeps database rules in Postgres
(decision 001), and makes it easy to scope every query to its user.

**Options.**
- **TypeORM 1.x.** Official NestJS integration (`@nestjs/typeorm`), entities as decorated classes, generated
  migrations, already well known to the author. Weak point: query result types do not reflect partial selects or
  loaded relations.
- **Prisma.** Excellent types and developer experience, very common in TypeScript job postings. `CHECK`
  constraints and `pg_trgm` indexes cannot be declared in the schema, and at decision time its `latest` npm tag
  pointed to a release candidate, so its stable line was unclear.
- **Drizzle.** Schema in TypeScript, strong inferred types, close to SQL, `CHECK` and `pg_trgm` indexes in the
  schema. No official NestJS integration, and still 0.x with 1.0 in beta.

**Decision.** TypeORM 1.x. It is the NestJS standard, it is actively maintained (1.0 shipped in May 2026 with
frequent releases since), and the author knows it well enough to explain every line.

**Consequences.**
- Read the v1.0 release notes and upgrade guide before writing code: most examples online are still for 0.3.
- `synchronize` is always off. Every schema change is a reviewed migration.
- Indexes, foreign keys and checks get explicit names in the entities, so generated migrations match the
  entities and a dry run of `migration:generate` reports no changes.
- Controllers never return entities directly; services map them to response DTOs. This covers the weak query
  types and keeps internal columns out of the API.
- Every user-owned table has a non-null `user_id` foreign key, and every query on it filters by the current user.
  The exact mechanism is designed in v0.1, with tests that prove one user cannot read another user's rows.

---

## 005. Validation: class-validator at the API boundary, zod for external data

- **Date:** 2026-11-18
- **Status:** Superseded by 007.

**Context.** With separate repositories (decision 003), schemas cannot be shared as code between the API and the
web app; the contract between them is the OpenAPI spec the API publishes. Separately, some data comes from
sources Kairo does not control: the model's replies (v0.6) and public job feeds (v0.8).

**Options.**
- **class-validator + `@nestjs/swagger` for request DTOs, zod for external data.** The NestJS standard; the
  OpenAPI spec is generated from the DTOs. Two validation tools, each with its own boundary.
- **zod everywhere through `nestjs-zod`.** One schema language. At decision time `nestjs-zod` 5.6.0 only declared
  support for NestJS 10 and 11, so it would mean staying off NestJS 12 or forcing peer dependencies.
- **zod everywhere with a hand-written pipe.** No extra dependency, but no generated OpenAPI spec, which the web
  app needs for its types.

**Decision.** class-validator for everything that enters through the HTTP API, zod for external data at the moment
it is read. The web app generates its types from `openapi.json` with `openapi-typescript`.

**Consequences.**
- The global `ValidationPipe` runs with `whitelist: true` and `forbidNonWhitelisted: true`: an unknown field is
  rejected with a 400 that names it, never silently dropped.
- The `@nestjs/swagger` CLI plugin infers schema metadata from TypeScript types, to keep decorators to a minimum.
- A decorator can still disagree with its TypeScript type (`@IsString()` on a `number`); tests on each endpoint
  catch it.
- `class-transformer` has had no release since 2022. It is stable and still used in the NestJS docs, but it is a
  dependency to watch.
- A change to a DTO means regenerating the types in `kairo-web` (see decision 003).

---

## 006. Authentication: JWT access token with rotating refresh tokens, Argon2id passwords, role guards

- **Date:** 2026-11-18
- **Status:** Superseded by 008.

**Context.** v0.1 needs login, two roles (`admin` manages accounts, `user` uses the app) and accounts the admin
can deactivate. Kairo runs locally for now, but it is also a portfolio piece for roles where JWT, token storage,
revocation and RBAC come up in interviews.

**Options.**
- **Server-side sessions in Postgres** (random token in an `httpOnly` cookie, hashed in a `sessions` table).
  Simplest, with real logout and instant deactivation. Less common as a keyword in job postings.
- **JWT access token plus rotating refresh tokens.** The most common pattern in Node and NestJS roles. More moving
  parts: rotation, reuse detection, and an extra check so deactivation does not wait for the access token to expire.
- **Better Auth.** A complete library with roles and an admin plugin, but it owns its tables outside the TypeORM
  migrations and its NestJS integration is community-maintained.
- **Password hashing:** Argon2id (`argon2`), scrypt (`node:crypto`, no dependency), bcrypt (older, 72-byte limit).

**Decision.** JWT access token with rotating refresh tokens, using `@nestjs/passport` and `@nestjs/jwt`.
Passwords hashed with Argon2id.

- **Access token:** a JWT signed with a secret from `.env`, valid for 15 minutes, sent in an `httpOnly` cookie.
  Never stored in `localStorage` or readable by JavaScript.
- **Refresh token:** an opaque random value (not a JWT), valid for 30 days, in an `httpOnly` cookie scoped to the
  refresh endpoint. Only its SHA-256 hash is stored, in a `refresh_tokens` table with `user_id` and expiry. A fast
  hash is enough because the token is random and long, unlike a password.
- **Rotation and reuse detection:** every refresh issues a new refresh token and invalidates the old one. If an
  already used token comes back, every refresh token of that user is revoked.
- **Logout and deactivation** delete the user's refresh tokens. The access token check also confirms the account
  is still active, so deactivation takes effect on the next request instead of up to 15 minutes later.
- **Passwords:** Argon2id with at least OWASP's minimum parameters (`m=19456` KiB, `t=2`, `p=1`). Only the encoded
  hash (algorithm, parameters, salt, hash) is stored; passwords are never encrypted or recoverable.
- **Roles:** a `role` column (`admin` or `user`). A global auth guard protects every route except those marked
  `@Public()`. `@Roles('admin')` with a `RolesGuard` protects account management routes. Admins get no bypass in
  data queries: they only see their own data, like any user.

**Consequences.**
- New dependencies, each explained when installed: `@nestjs/passport`, `passport`, `passport-jwt`, `@nestjs/jwt`,
  `cookie-parser`, `argon2`. `argon2` is native and may need `pnpm approve-builds`.
- Cookies are `SameSite=Lax`, the API only accepts JSON, and CORS allows only the web app's origin with
  credentials. Together they cover CSRF for this setup.
- JWT secrets live in `.env` and the API refuses to start if they are missing.
- Login rate limiting (`@nestjs/throttler`) is deferred because Kairo runs locally. It must be added before any
  deployment.

---

## 007. Validation: zod everywhere through Nest's Standard Schema pipe

- **Date:** 2026-11-19
- **Status:** Accepted. Supersedes 005.

**Context.** Decision 005 assumed zod at the API boundary needed `nestjs-zod`, which does not support NestJS 12.
The NestJS 12 docs show otherwise: `StandardSchemaValidationPipe` validates any Standard Schema library, zod
included, through `@Body({ schema })`, `@Query({ schema })` and `@Param('id', { schema })`, and `@nestjs/swagger`
turns those schemas into the OpenAPI document with no configuration for zod 4.2 or later. Decision 005 was made
from npm metadata without reading the NestJS 12 docs.

**Options.**
- **zod everywhere with `StandardSchemaValidationPipe`.** One schema per shape: validation, the TypeScript type and
  the OpenAPI schema come from it. The same library validates external data.
- **Keep decision 005.** class-validator for request DTOs, zod for external data. Two validation tools and two
  extra dependencies (`class-validator`, `class-transformer`).

**Decision.** zod everywhere. The global `StandardSchemaValidationPipe` validates every request; model replies and
job feeds are parsed with zod when they are read.

**Consequences.**
- Request objects use `z.strictObject()`, so an unknown field is rejected instead of silently dropped (plain
  `z.object()` strips unknown keys).
- Types come from the schemas (`z.infer`); there are no DTO classes.
- `class-validator`, `class-transformer` and `nestjs-zod` are not used. Variants of a schema use zod (`.partial()`,
  `.pick()`) instead of `@nestjs/swagger` mapped types.
- The web app still generates its types from `openapi.json` with `openapi-typescript` (decision 003).
- Only zod is used, so no Standard Schema vendor detection or custom converter is needed.

---

## 008. Authentication: NestJS authentication module with server-side sessions

- **Date:** 2026-11-19
- **Status:** Accepted. Supersedes 006.

**Context.** Decision 006 designed a custom JWT setup on Passport before checking the NestJS 12 docs. NestJS 12
ships first-party `@nestjs/authentication` and `@nestjs/authorization`. The authentication module offers
server-side sessions in an `httpOnly` cookie, and JWT bearer tokens returned in JSON and sent in the
`Authorization` header. It is storage-agnostic: the app implements its store interfaces, and the docs include a
TypeORM implementation and a contract test suite. Both packages are at 0.1.x.

**Options.**
- **Official module, session mode.** The NestJS 12 standard for browser apps: `httpOnly` cookie, hashed session
  tokens, CSRF helper, instant revocation. Google sign-in (OpenID Connect), password reset and email verification
  are built in. Passwords use scrypt. Pre-1.0.
- **Official module, JWT mode.** Meant for API clients. In a browser, JavaScript would have to hold the access and
  refresh tokens, which exposes them to XSS.
- **Custom JWT in `httpOnly` cookies** (decision 006). Full control, but all the security code is ours while the
  framework's standard goes another way.

**Decision.** Official module in session mode, with `@nestjs/authorization` for permissions.

- **Sessions:** the `__Host-sid` cookie (`HttpOnly`, `Secure`, `SameSite=Lax`). Only the SHA-256 hash of the session
  token is stored, with absolute and idle lifetimes.
- **Storage:** a `TypeOrmAuthenticationStore` implementing the module's store interfaces, with its entities and
  migrations, verified with the package's contract test suite against PostgreSQL.
- **Users and roles are ours:** a `users` table with `role` (`admin` or `user`) and an active flag. Deactivating an
  account revokes its sessions.
- **Passwords:** the module's `PasswordHasher` (scrypt with OWASP parameters, `needsRehash()` for upgrades).
- **CSRF and origins:** the web app's origin goes in `session.trustedOrigins`, and the API calls
  `app.enableCsrfProtection()`.
- **Permissions:** policy classes enforced with `@Can()`. No `before()` bypass for admins: they manage accounts and
  see only their own data. Filtering every query by the current user stays our responsibility, with tests that
  prove one user cannot read another user's rows.

**Consequences.**
- New dependencies: `@nestjs/authentication` and `@nestjs/authorization`. Both are pinned to exact versions while
  they are 0.x, and their changelogs are read before every upgrade.
- The module's tables store `user_id` as text with no foreign key, so revoking sessions on deactivation or
  deletion is done explicitly in code.
- The session cookie is `Secure`. Whether browsers accept it on `http://localhost` is checked when the skeleton is
  built; if not, local development runs over HTTPS.
- Passport, `@nestjs/jwt` and `argon2` are not used. Argon2id is dropped in favor of the module's scrypt.
- Login rate limiting (`@nestjs/throttler`) is still deferred and must be added before any deployment.

---

## 009. Database naming: snake_case through a custom naming strategy

- **Date:** 2026-11-19
- **Status:** Accepted

**Context.** TypeORM 1.x names tables in snake_case but keeps columns as the property name (`createdAt`), which
PostgreSQL then needs quoted in every hand-written query. Constraint and index names are deterministic hashes.

**Options.** A naming strategy that extends `DefaultNamingStrategy` and snake-cases columns; an explicit
`name: 'created_at'` on every column; or camelCase columns.

**Decision.** A small `SnakeNamingStrategy` of our own, about 15 lines, with no dependency.

**Consequences.** Columns follow the PostgreSQL convention without per-column names, and a forgotten `name:` can no
longer leave a camelCase column behind. Decision 004 still applies: constraints and indexes we reference get
explicit, readable names.

---

## 010. First admin: a setup endpoint guarded by an advisory lock

- **Date:** 2026-11-19
- **Status:** Accepted

**Context.** `docs/IDEA.md` says the first account becomes admin. Two requests arriving at the same time must not
both create one.

**Options.** `POST /auth/setup`, open only while there are no users; or a terminal command (`pnpm create-admin`)
with no public endpoint, which gives someone who clones the repo no first-run screen.

**Decision.** `POST /auth/setup`. It takes `pg_advisory_xact_lock` inside a transaction, counts users, and creates
the admin only if there are none. A concurrent second request waits for the lock, finds a user and is rejected.

**Consequences.** Once any user exists, the endpoint is closed for good. `GET /auth/setup` tells the web app
whether to show the first-run screen.

---

## 011. Forced password change for accounts created by an admin

- **Date:** 2026-11-19
- **Status:** Superseded by 016

**Context.** The admin creates accounts with a temporary password. If it stayed valid, the admin could sign in as
that user and read their data, which breaks the rule that admins cannot see other users' data.

**Options.** Force a change on first sign-in, or trust the admin.

**Decision.** Accounts created by an admin start with `must_change_password = true`. Until the user changes it,
every route except `POST /auth/password` and `POST /auth/sign-out` returns 403.

**Consequences.** The admin rule holds in practice, not only in queries. The first admin, created through setup,
chooses their own password and starts with the flag off.

---

## 012. Password length: 15 to 128 characters, no composition rules

- **Date:** 2026-11-19
- **Status:** Superseded by 015

**Context.** Passwords are the only factor in v0.1.

**Options.** 15 characters, what NIST SP 800-63B asks for single-factor passwords; or 12, easier but below it.

**Decision.** 15 minimum, 128 maximum, no rules about uppercase letters, digits or symbols, following NIST.

**Consequences.** The maximum bounds the work scrypt does per request.

---

## 013. End-to-end tests run against a `kairo_test` database in the same container

- **Date:** 2026-11-19
- **Status:** Accepted

**Context.** Authentication and user isolation have to be tested against a real PostgreSQL, not mocks.

**Options.** A second database in the existing container; or Testcontainers, a fresh PostgreSQL per run, more
isolated but one more dependency and slower.

**Decision.** A `kairo_test` database in the `kairo-db` container, created by an init script, migrated before the
end-to-end suite runs and cleaned between tests.

**Consequences.** `pnpm db:up` is needed before `pnpm test:e2e`. Development data in `kairo` is never touched by tests.

---

## 014. Sessions last 14 days, or 3 days without use

- **Date:** 2026-11-19
- **Status:** Accepted

**Context.** `@nestjs/authentication` ends a session at an absolute lifetime, however active, and earlier after an
idle timeout. Its defaults are 7 days and 1 day. Kairo is a tool used almost every day on a personal machine.

**Options.** The defaults (7d / 1d: signed out after a single day off); 14d / 3d, the example in the official docs;
or 30d / 7d, fewer sign-ins but a stolen cookie stays useful for longer.

**Decision.** `absoluteTtl: '14d'` and `idleTtl: '3d'`.

**Consequences.** One sign-in every two weeks in daily use. Revisit before any public deployment. kairo-web's origin
comes from a new `WEB_ORIGIN` variable (default `http://localhost:3000`), shared by CORS, `enableCsrfProtection()` and
`session.trustedOrigins` through `src/app.setup.ts`.

---

## 015. Any password up to 128 characters, no minimum length

- **Date:** 2026-11-19
- **Status:** Accepted (supersedes 012)

**Context.** Decision 012 asked for 15 characters. For a personal tool that is a chore, and the author wants short
passwords such as `abc123` to work, now and after deployment.

**Options.** No minimum; a light minimum of 6; or keep 15 and bind the API to `127.0.0.1` only.

**Decision.** No minimum length and no composition rules: any non-empty password of up to 128 characters. Each
account owner chooses how strong their own password is.

**Consequences.** The maximum still bounds the work scrypt does per request, and hashing is unchanged. A short password
is easy to guess, so the sign-in throttler planned before deployment (decision 008) is what limits guessing.

---

## 016. Forced password change: a global guard, with `GET /auth/me` allowed

- **Date:** 2026-11-19
- **Status:** Accepted (supersedes 011)

**Context.** Decision 011 stands: the admin creates accounts with a temporary password, and if it stayed valid the
admin could sign in as that user and read their data. Two things were open: where the rule lives, and which routes
stay reachable. With only `POST /auth/password` and `POST /auth/sign-out`, a web app reloaded on the change-password
screen cannot even read who is signed in.

**Options.** For the rule: a global guard of our own; a check in every `@nestjs/authorization` policy, repeated in each
module and easy to forget; or the library's `mfa: 'pending'` session state, which exists for a second factor. For the
routes: 011's two, or those two plus `GET /auth/me`, which only reads the caller's own profile.

**Decision.** Accounts created by an admin start with `must_change_password = true`. A global `PasswordChangeGuard`,
after the authentication guard, answers 403 with `error: 'password_change_required'` while the flag is true, on every
route except those marked `@AllowPendingPasswordChange()`: `POST /auth/password`, `POST /auth/sign-out` and
`GET /auth/me`.

**Consequences.** The rule lives in one place and closes new routes by default. The first admin, created through
setup, chooses their own password and starts with the flag off. Changing the password clears the flag, rotates the
current session and ends the account's other sessions.

---

## 017. Admin accounts: generated temporary passwords, a lock for the last admin, and password resets

- **Date:** 2026-11-19
- **Status:** Accepted

**Context.** Step 5 of v0.1 adds the admin endpoints. Three things had more than one reasonable answer: who picks the
temporary password of a new account, how two concurrent changes are kept from leaving no active admin, and what
happens when a user forgets their password, since Kairo sends no email.

**Options.**
- Temporary password: generated by the API and shown once; or typed by the admin, who tends to reuse something simple.
- Last admin: an advisory lock, as in decision 010; a `SERIALIZABLE` transaction with retries; or `SELECT … FOR
  UPDATE` on the admin rows. A single conditional `UPDATE` is not enough: with two admins demoting each other at the
  same time, each still sees the other as an admin, and both pass.
- Forgotten passwords: an admin reset endpoint now; or the backlog, which leaves only a manual database fix.

**Decision.** The API generates the temporary password (12 random characters from an alphabet without look-alikes,
grouped as `xxxx-xxxx-xxxx`) and returns it once; only its hash is stored. Role and status changes run in a
transaction that takes `pg_advisory_xact_lock`, counts the other active admins and refuses with 409 when none would be
left. `POST /admin/users/:id/password` gives the account a new temporary password, turns the forced change on and ends
its sessions.

**Consequences.** The admin never chooses a user's password, and still cannot use one for long: the forced change
(decision 016) replaces it at the first sign-in. The lock serializes admin changes, which are rare.


---

## 018. kairo-web reaches the API through Next.js rewrites

- **Date:** 2026-11-20
- **Status:** Accepted

**Context.** kairo-web runs on `localhost:3000` and the API on `localhost:4000`: two origins for the browser, which
matters for the session cookie, CORS and the CSRF check.

**Options.** Rewrites in `next.config.ts` that forward `/api/*` to the API; direct browser calls to the API with
`credentials: 'include'`; or a Backend for Frontend with a route handler per endpoint.

**Decision.** Rewrites. The browser only ever talks to kairo-web's origin, so the cookie is first-party and requests
are same-origin. Server Components call the API directly (`API_URL`) and forward only the session cookie, never every
incoming header, as the Next.js Backend for Frontend guide asks.

**Consequences.** One origin in deployment too. CORS and `WEB_ORIGIN` on the API stay as a second line, for direct
calls.

---

## 019. kairo-web reads in Server Components and writes from the client

- **Date:** 2026-11-20
- **Status:** Accepted

**Context.** Next.js 16 renders Server Components by default; interactive parts are Client Components.

**Options.** Reads in Server Components, mutations from Client Components through `/api` and then `router.refresh()`;
everything client-side with TanStack Query; or Server Actions for mutations, which receive the API's `Set-Cookie`
on the Next.js server and would have to copy it to the browser by hand.

**Decision.** Reads in Server Components, mutations from the client. No data-fetching library for now.

**Consequences.** No extra dependency, and the patterns of the official docs. TanStack Query can be added later where a
screen needs client-side caching.

---

## 020. API types and client generated from OpenAPI

- **Date:** 2026-11-20
- **Status:** Accepted

**Context.** The API publishes `/docs/openapi.json` (decision 007). The web app should stop compiling when the API
changes, not fail in front of the user.

**Options.** `openapi-typescript` for the types plus `openapi-fetch` as a small typed `fetch`; Orval or hey-api, which
generate whole clients and React Query hooks; or hand-written types.

**Decision.** `openapi-typescript` and `openapi-fetch`. `pnpm api:types` regenerates the types from the running API,
and the generated file is committed.

**Consequences.** Routes, bodies and responses are checked at compile time with a few KB of runtime code.

---

## 021. UI with Tailwind CSS 4 and shadcn/ui

- **Date:** 2026-11-20
- **Status:** Accepted

**Options.** Tailwind with shadcn/ui, whose components (built on Radix) are copied into the repo; Tailwind alone, with
every component and its accessibility built by hand; or a full library such as Mantine or MUI.

**Decision.** Tailwind CSS 4 and shadcn/ui.

**Consequences.** The component code lives in kairo-web and can be changed freely; accessibility comes from Radix.

---

## 022. kairo-web starts from the `create-next-app` defaults

- **Date:** 2026-11-20
- **Status:** Accepted

**Context.** Next.js 16.4 asks for TypeScript, linter, React Compiler, Tailwind, `src/`, App Router, Cache Components,
import alias and `AGENTS.md`.

**Decision.** The recommended defaults: TypeScript, ESLint (with the Next.js rules), no React Compiler, Tailwind, no
`src/`, App Router, Turbopack, Cache Components, `@/*`, and `AGENTS.md`. Agent feedback off. A web app manifest
(`app/manifest.ts`) makes it installable with Safari's "Add to Dock".

**Consequences.** With Cache Components, anything that reads the session sits behind `<Suspense>` and the rest of a
page prerenders, following the "Authentication with Cache Components" guide. kairo-web lints with ESLint while the API
uses oxlint.

---

## 023. Spanish and English with next-intl, the locale in the URL

- **Date:** 2026-11-20
- **Status:** Accepted

**Context.** Kairo is used daily in Spanish and shown in English as a portfolio piece. Adding languages later means
hunting every hard-coded string across every screen.

**Options.** One language now and translations later; both now with `next-intl`, the locale in the URL (`/es/...`,
`/en/...`); or both with the locale in a cookie only. With Cache Components (decision 022), reading a cookie outside
`<Suspense>` is a build error, and every translated string depends on the locale, so the cookie-only option would put
the whole app behind a boundary and lose the prerendered pages.

**Decision.** `next-intl` with prefix routing: a `[locale]` segment, `es` and `en`, Spanish by default. `proxy.ts`
picks the first locale from the path, then the `NEXT_LOCALE` cookie, then the browser's languages. The locale reaches
`i18n/request.ts` through `next/root-params`. Every UI string lives in `messages/es.json` and `messages/en.json`, typed
so a missing or misspelled key does not compile.

**Consequences.** Pages prerender once per locale. A screen writes `t('key')` instead of literal text. The language
switcher keeps the current path and changes only its prefix.

---

## 024. Forms with React Hook Form and zod

- **Date:** 2026-11-20
- **Status:** Accepted

**Options.** React 19's `useActionState` with no library, the API's 400 answers as the only validation; React Hook
Form with zod through `@hookform/resolvers`; or TanStack Form.

**Decision.** React Hook Form and zod 4, with shadcn/ui's `Field` components. Form schemas mirror the API's rules to
give feedback while typing; their messages are translation keys.

**Consequences.** The API still decides: its 400 and 409 answers are shown on the form too. The web app's schemas are
written by hand and kept in line with the API's.

---

## 025. Light and dark theme with next-themes and a Switch

- **Date:** 2026-11-20
- **Status:** Accepted

**Options.** Follow the operating system only, with CSS; or `next-themes`, which the shadcn/ui guide uses.

**Decision.** `next-themes` with the `class` attribute, following the system until the user flips a shadcn/ui
`Switch` between light and dark; the choice is remembered in the browser.

**Consequences.** No flash of the wrong theme on load. The root `<html>` needs `suppressHydrationWarning`, because
`next-themes` sets its class before React hydrates.

---

## 026. Temporary passwords expire after 72 hours

- **Date:** 2026-11-23
- **Status:** Accepted

**Context.** A temporary password (decision 017) stays pending until the user changes it (decision 016), and until now
it never stopped working. One handed out over a chat and never used stayed valid for months. Reviewing this also
showed a limit decision 016 does not state: the admin knows each temporary password and can reset any account, so the
admin can always change a user's password and sign in as them. The forced change keeps the admin from using a
temporary password unnoticed for long, not from taking an account over.

**Options.** Temporary passwords that expire; telling the user when the admin reset their password, so a takeover is
noticed; or documenting the limit only.

**Decision.** A temporary password expires 72 hours after the admin creates or resets the account
(`users.temporary_password_expires_at`). After that, sign-in with it answers 403 `temporary_password_expired`, and any
session it opened ends, so a new one has to come from the admin. Changing the password clears the expiry. Telling
the user about resets goes to the ideas backlog, before any public deployment.

**Consequences.** A forgotten temporary password stops working on its own. The admin sees each account's expiry in
`GET /admin/users` and resets it when needed.

---

## 027. kairo-web tests: Playwright for flows, Vitest for logic

- **Date:** 2026-11-23
- **Status:** Accepted

**Context.** Every web step so far was checked by hand in a browser. Vitest does not support async Server Components
yet, which most kairo-web pages are, so the Next.js testing guide recommends end-to-end tests for them.

**Options.** For flows: Playwright, Cypress, or manual checks. For logic: Vitest on pure functions, Vitest with
Testing Library on components, or nothing. For browsers: Chromium only, or Chromium, Firefox and WebKit.

**Decision.** Playwright (Chromium only for now) for the user flows, and Vitest for pure logic such as the form
schemas. `pnpm test:e2e` starts the API from `../kairo-api` on port 4100 against `kairo_test` and a production build
of the web app on port 3100, built into `.next-e2e` so it never touches a running `pnpm dev`. Before each test it
empties `kairo_test` with `pg`, refusing any database whose name does not end in `_test`, as the API's tests do
(decision 013).

**Consequences.** The web end-to-end tests need the API repository cloned next to this one and the database up.
WebKit (Safari) can be added later as another Playwright project.

---

## 028. Job stages, with "rejected" apart from "discarded", and their history

- **Date:** 2026-11-23
- **Status:** Accepted

**Context.** `docs/IDEA.md` listed six stages: to review, to apply, applied, interview, offer, discarded. Metrics
(v0.9) will need the response rate and the time between stages.

**Options.** The six stages, with only the current one stored; or the stages with "rejected" (the company said no)
apart from "discarded" (the user dropped it), "accepted" as the happy ending, and every stage change kept with its date.

**Decision.** Eight stages: `to_review`, `to_apply`, `applied`, `interviewing`, `offer`, `accepted`, `rejected` and
`discarded`. Every change is recorded in `job_stage_changes` (from, to, when), in the same transaction as the change.

**Consequences.** A job can move between any two stages; the history keeps the path. Metrics can tell "the company
said no" from "I dropped it" and measure time in each stage, data that could not be rebuilt later.

---

## 029. Salaries as integer ranges, compared only in the same currency and period

- **Date:** 2026-11-23
- **Status:** Accepted

**Context.** Postings state salaries in different currencies (MXN, USD…) and periods (monthly, yearly), and each
user has a target (the criteria).

**Options.** Store a free-text salary; or integer minimum and maximum with a currency and a period, compared with the
target only when both match; or convert currencies through an exchange-rate service.

**Decision.** `salary_min` and `salary_max` as integers in whole units, `salary_currency` (ISO 4217, such as `MXN`)
and `salary_period` (`month` or `year`). A job meets the salary criterion when its maximum reaches the target in the
same currency and period; a different currency or period answers "not comparable", with no conversion.

**Consequences.** No external service and no stale exchange rates. A posting in another currency is shown as not
comparable instead of being guessed. The target lives only in the database, never in the repository.

---

## 030. The jobs list is a table with stage tabs; a board comes later

- **Date:** 2026-11-23
- **Status:** Accepted

**Options.** A table with a tab per stage, search and sorting; or a kanban board with drag and drop, which needs a
library such as dnd-kit and much more work.

**Decision.** A table with stage tabs, search by company or title, and sorting by next follow-up. The board goes to
the ideas backlog.

**Consequences.** v0.2 ships sooner with a view that scales to many jobs. The board can be added on top of the same API.

---

## 031. Duplicate detection with pg_trgm

- **Date:** 2026-11-23
- **Status:** Accepted

**Context.** The same posting is easy to save twice, from LinkedIn and from the company's site. It was first left to
the author as a `TODO(Raymundo)`; later the author chose to have it implemented and explained instead.

**Decision.** When a job is created, the API warns about the user's jobs with the same URL, or with both a company and
a title similar enough according to PostgreSQL's `pg_trgm`. It warns, never blocks.

- **Company:** `word_similarity` in both directions, so a shorter name matches a longer one ("Acme" and "Acme
  Robotics Inc.").
- **Title:** `similarity`, which weighs the whole text, so "Senior Full-Stack Engineer" matches "Senior Fullstack
  Engineer" (0.86) but "Senior Backend Engineer" does not (0.52).
- **Threshold:** 0.6 for both, chosen from examples like these. Requiring both keeps another role at the same company,
  or the same role elsewhere, from being flagged. A wrong warning costs little; a missed one means a posting saved
  twice.
- **Order:** same URL first, then the most similar; at most five.
- **No trigram index:** only the user's own jobs are compared (found through `jobs_user_id_idx`), and a GIN index
  only serves pg_trgm's operators (`%`, `<%`), not these function calls.

**Consequences.** The check only ever looks at the current user's jobs. Tests prove it, as for every module, and each
rule (user, the job itself, URL, threshold, order) has a test that fails without it. URLs are compared exactly:
stripping query strings would break job boards that put the posting's id there.

---

## 032. License when the repositories go public: all rights reserved

- **Date:** 2026-11-23
- **Status:** Accepted

**Context.** Both repositories go public with v0.2 (decision 002), so their license has to be stated.

**Options.** All rights reserved, so the code can be read but not reused; or MIT, so anyone can use, copy and modify
it, commercially too, keeping the copyright notice.

**Decision.** All rights reserved, stated in each README. There is no `LICENSE` file.

**Consequences.** The projects work as a portfolio without granting reuse. A more permissive license can be adopted
later; a permission granted under MIT could not be taken back.

**Also decided.** The history goes public as it is, with the commit author's email, and the demo seed is set aside
to the ideas backlog.

---

## 033. Tasks: optionally linked to a job, kept when done

- **Date:** 2026-11-23
- **Status:** Accepted

**Context.** v0.3 adds manual tasks ("prepare the Acme interview", "write a LinkedIn post"). Many belong to a posting,
some do not.

**Options.**
- **Link:** standalone tasks only; or tasks with an optional job.
- **When the job is deleted:** delete its tasks with it (and say so in the confirmation); or keep them without the job.
- **When a task is done:** delete it; or keep it with the moment it was done.

**Decision.** A task has a title, optional notes, an optional due day and an optional job. Deleting the job keeps its
tasks, unlinked (`ON DELETE SET NULL`). A done task is kept, with `done_at`, and can be opened again.

**Consequences.** A task is never lost without the user noticing, a mistaken "done" can be undone, and Metrics (v0.9)
can count finished work. The service has to check that a task's job is the same user's.

---

## 034. The Today screen: four sections and actions on follow-ups

- **Date:** 2026-11-23
- **Status:** Accepted

**Options.** Only what is overdue or due today; or also the next seven days and the tasks without a day. For
follow-ups, only a link to the job; or acting on them from Today.

**Decision.** Today replaces the home page with **Overdue**, **Today**, **Next 7 days** and **No date**, and **Done
today** collapsed at the end. Follow-ups get **Done** (clears the follow-up) and **Postpone** (a new day) besides the
link to the job. Jobs in a closed stage (`accepted`, `rejected`, `discarded`) are left out.

**Consequences.** One screen for the day's work, without surprises from what is coming. The follow-up actions reuse
`PATCH /jobs/:id`, so there is no new endpoint for them.

---

## 035. "Today" is the browser's day

- **Date:** 2026-11-23
- **Status:** Accepted

**Context.** Which section an item goes in depends on the user's calendar day, which depends on their time zone.
Cache Components refuses the current time on the server, and the server's time zone need not be the user's.

**Options.** The browser groups the items with its own date; or the user's time zone is stored in their account and
the API filters by day, which needs a settings screen.

**Decision.** `GET /today` answers every open item, not filtered by day, and the browser groups them with its own
date (`lib/today.ts`). Done tasks come from the last 48 hours, enough for any time zone's "done today".

**Consequences.** Today is always the user's real day, travel included, with nothing to configure. The answer grows
with the open items, which stay few for one person.

---

## 036. Contacts relate to many jobs

- **Date:** 2026-11-24
- **Status:** Accepted

**Context.** v0.4 adds the people the user talks to during a search. A recruiter at an agency may bring several
postings; a friend who refers the user may know about more than one role at their company.

**Options.** A contact with one optional job, like a task (decision 033); or contacts linked to any number of jobs,
and jobs to any number of contacts.

**Decision.** Many to many, through a `job_contacts` table. Deleting a contact or a job removes only their links.
A contact can also have no job at all.

**Consequences.** Each person is saved once, whatever the number of postings. Linking needs its own endpoints, and the
service checks that both the contact and the job are the user's. Metrics (v0.9) can compare jobs with and without a
contact.

---

## 037. A contact's reminder is a next day and a note

- **Date:** 2026-11-24
- **Status:** Accepted

**Options.** A next follow-up day and note, as on a job; or a cadence ("every 30 days") from the last conversation.

**Decision.** A next day and an optional note (`next_follow_up_on`, `next_follow_up_note`). Today shows it with
**Done** and **Postpone**, as a job's follow-up (decision 034).

**Consequences.** One way to follow up across Kairo, and specific days ("after her trip") fit. Nothing reschedules
itself: after writing to someone, the user sets the next day if there is one.

---

## 038. A log of conversations with each contact

- **Date:** 2026-11-24
- **Status:** Accepted

**Options.** Free notes on the contact; or one entry per conversation, with its day, channel and a short note.

**Decision.** A `contact_interactions` table: the day, the channel (`email`, `linkedin`, `call`, `meeting`, `other`)
and an optional note. Entered by hand: no LinkedIn automation of any kind.

**Consequences.** "When did I last talk to her, and about what?" has an answer, and Metrics (v0.9) can count
conversations. It is one more table and form.

---

## 039. A contact's company is free text

- **Date:** 2026-11-24
- **Status:** Accepted

**Options.** Free text, as `jobs.company`; or a `companies` table shared by jobs and contacts.

**Decision.** Free text. A shared companies table is reconsidered with the Radar (v0.8), which tracks target
companies.

**Consequences.** No change to jobs in this version. The same company can be written two ways; linking a contact to
its jobs is what ties them together.

---

## 040. Skills are a list of their own

- **Date:** 2026-11-25
- **Status:** Accepted

**Context.** v0.5 adds learning items (videos, courses, articles, books, projects), each training one or more skills.
In v0.6, AI analysis will find the skills a posting asks for and compare them with the user's.

**Options.** Free-text tags on each item; or a `skills` table per user, linked to items many to many.

**Decision.** A `skills` table: each skill is saved once per user, matched ignoring case and surrounding spaces, so
"TypeScript" and " typescript" are the same skill. Items link to any number of skills through `learning_item_skills`.
The item form takes names; the API creates the skills that do not exist yet.

**Consequences.** One place to see everything that trains a skill, renaming fixes every item at once, and v0.6 can
match a posting's skills exactly. It needs its own screen to rename and delete skills.

---

## 041. A learning item's progress is its status

- **Date:** 2026-11-25
- **Status:** Accepted

**Options.** A status only; or a status and a percentage.

**Decision.** `to_start`, `in_progress`, `done` and `dropped`, with the moment it was finished (`finished_at`) when it
is done.

**Consequences.** One click to update, nothing that goes stale. Metrics (v0.9) can count finished items per week.

---

## 042. Today shows the study item the user marks as focus

- **Date:** 2026-11-25
- **Status:** Accepted

**Options.** The item the user marks as focus; the in-progress item untouched for longest, picked by Kairo; or nothing
in Today yet.

**Decision.** The user marks one item as their focus, at most one at a time (a partial unique index enforces it).
Marking another moves the focus; finishing or dropping the item clears it. `GET /today` returns it, and Today shows it.

**Consequences.** The user decides what deserves their time, and Today stays one screen for the day's work. An item
the user set aside on purpose never shows up uninvited.

---

## 043. Learning items are not linked to jobs

- **Date:** 2026-11-25
- **Status:** Accepted

**Options.** No link between items and jobs, with skills as the bridge; or an optional job on each item, as on tasks.

**Decision.** No link in v0.5. Skills connect learning and postings once v0.6 extracts a posting's skills; a one-off
("study GraphQL for the Acme interview") is a task linked to the job.

**Consequences.** No overlap with tasks or with what v0.6 adds. A job's page cannot list study items until then.

---

## 044. kairo-web header: the sections in view, the account in a menu

- **Date:** 2026-11-25
- **Status:** Superseded by 083

**Context.** The header held every section, the language, the theme, the user's name, the password page and sign-out
in one row. With Learning it no longer fit, even on a laptop window.

**Options.** The sections in view and the rest in a menu under the user's name; everything behind a menu button below
some width; or a sidebar.

**Decision.** The header keeps the four sections (Today, Jobs, Contacts, Learning) in view and marks the current one.
On a phone they show as icons only, keeping their names for screen readers. The user's name opens a menu with their
email, Admin (for admins), Password, the language, the dark theme and sign-out, built with the shadcn/ui
`DropdownMenu` already in the app. Signed-out pages keep the language buttons and the theme `Switch` of decision 025.

**Consequences.** Moving between sections takes one click at any width, and the header has room for one more. Changing
the language or the theme takes two clicks instead of one. No new dependency.

---

## 045. The CV is text kept in Kairo, one per user

- **Date:** 2026-11-30
- **Status:** Accepted

**Context.** v0.6 compares a posting with the user's CV, and v0.7 will tailor that CV to each posting. The CV is
personal data: it never goes into the repo.

**Options.** Text the user pastes into a "My CV" screen; a PDF upload kept in the database; or a git-ignored local file
the API reads.

**Decision.** Plain text, one per user, in a `user_cvs` table, written on a "My CV" screen.

**Consequences.** Cheap to send to the model and easy for v0.7 to reuse. Several accounts each keep their own CV. The
formatting of a PDF is lost; the content is what the analysis needs. The CV is sent to the Anthropic API with every
analysis, and the screen says so.

---

## 046. An analysis belongs to a job, and only the latest is kept

- **Date:** 2026-11-30
- **Status:** Accepted

**Options.** One analysis per job, replaced when run again; every analysis of a job, kept as history; or an analysis of
pasted text with no job.

**Decision.** One per job, of the job's description, in `job_analyses`. Running it again replaces it. The analysis keeps
a hash of the CV and of the description it read, so the job's page can say when either changed since.

**Consequences.** The analysis lives where the job is, and feeds Learning, the job's tasks and the CV of v0.7. A job
needs a description to be analyzed. Earlier analyses are not kept.

---

## 047. The analysis is a fit level, the requirements and what to prepare, acted on by a click

- **Date:** 2026-11-30
- **Status:** Accepted

**Options.** A fit level with its requirements, gaps and topics to prepare, each turned into a learning item or a task
by a click; the same with a score from 0 to 100; or the analysis to read only.

**Decision.** A fit level (`high`, `medium`, `low`) with a short reason; each requirement marked as met, partly met or
missing, with the evidence from the CV and the skill it names; and topics to prepare for the interview. A click turns a
gap into a learning item with that skill, and a topic into a task on the job. Nothing is created without the click.

**Consequences.** No false precision: 72 against 75 means nothing. The analysis connects to Learning and Today, as the
roadmap asks, while the user decides what enters them. The model's output is untrusted input (CLAUDE.md, hard rules): it
is validated against a schema before it is saved, and shown as text only.

---

## 048. The analysis runs in the request, and the page waits

- **Date:** 2026-11-30
- **Status:** Accepted

**Options.** `POST /jobs/:id/analysis` calls the model and answers when it is done; or the request queues the analysis
and the page polls until a worker finishes it.

**Decision.** In the request. The page shows the analysis is running and keeps the button disabled. Next.js forwards
`/api/*` with a 30-second limit by default, so `experimental.proxyTimeout` is raised to cover the model's answer.

**Consequences.** No queue, states or worker, enough for a tool that runs locally. Closing the tab before the answer
loses that analysis (the model's tokens are still billed); running it again starts over.

---

## 049. Claude through the official SDK, with structured output

- **Date:** 2026-11-30
- **Status:** Accepted

**Options.** The official `@anthropic-ai/sdk`; or raw HTTP calls to the Messages API.

**Decision.** The official SDK, a new runtime dependency: typed requests and errors, retries, and a structured output
built from a zod schema, which constrains the model's answer; the same schema then validates it in code. The model is
`claude-opus-5-5` by default, `ANTHROPIC_MODEL` to change it, with a high effort. `ANTHROPIC_API_KEY` is optional:
without it the API answers 503 `ai_not_configured` and the web app says how to turn analysis on. Refusals use the
server-side fallback the API offers.

**Consequences.** One call per analysis, at roughly ten to fifteen US cents with today's prices. The core keeps working
without a key (docs/IDEA.md, principles). The posting is untrusted text that could carry instructions; the schema, the
validation and the click needed for every action keep it from doing anything but filling in an analysis.

---

## 050. Tests never call Claude: a fake Anthropic server answers them

- **Date:** 2026-11-30
- **Status:** Accepted

**Options.** A fake analyzer wired into the app for tests; or the real app code pointed at a fake Anthropic HTTP server
through the SDK's `ANTHROPIC_BASE_URL`.

**Decision.** A fake HTTP server, started by the tests only, answers as the Messages API would: a valid analysis, an
invalid one, a refusal, an error. The app has no test switch and nothing simulated in it.

**Consequences.** Tests are free, fast and repeatable, and they run the same code a real analysis runs, the schema
included. A real call is checked by hand, with the user's key, before the version ships.

---

## 051. Claude tailors the CV from the text CV, and never invents

- **Date:** 2026-11-30
- **Status:** Accepted

**Context.** v0.7 makes a version of the CV for each posting, in the Harvard format, which needs sections: a header,
experience, education and skills. The CV of decision 045 is free text.

**Options.** Claude builds each tailored CV from the text CV, the posting and its analysis; a master CV the user keeps
in a form by sections, from which each tailored CV picks; or a template that lays out the text CV the same way for
every posting, without AI.

**Decision.** Claude builds it, as a structured output held to a schema (decision 049). It may choose, reorder and
reword only what the CV says, never add experience, dates, titles, figures or skills the CV does not show. Its answer
also lists what it changed and why, so the user can check it.

**Consequences.** The user keeps one CV, in text. A tailored CV can still be wrong: the screen asks the user to check it
before sending it, and the list of changes shows where to look. Each generation is one call to Claude, priced like an
analysis.

---

## 052. One tailored CV per job, editable by sections

- **Date:** 2026-11-30
- **Status:** Accepted

**Options.** The generated CV can be edited section by section before it is exported; or it can only be generated
again.

**Decision.** One tailored CV per job, in `tailored_cvs`. Every part can be edited: the summary, each job with its
bullets, projects, education and skills. An edit is held to the same schema. Generating again replaces it; when the
user edited it, the web app asks first.

**Consequences.** A small fix costs nothing, and the user has the last word on every line. Earlier versions are not
kept, like analyses (decision 046).

---

## 053. The PDF comes from a page made for printing

- **Date:** 2026-11-30
- **Status:** Accepted

**Options.** A print-styled page saved through the browser's "Save as PDF"; a PDF built in the browser with
`@react-pdf/renderer`; or a PDF built on the server by a headless Chrome.

**Decision.** A print-styled page. "Download PDF" opens the browser's print dialog; print styles show only the CV, in
the Harvard layout, with `@page` setting the margins (supported in Safari since 18.2).

**Consequences.** No new dependency, one layout for the screen and the PDF, and a PDF whose text can be selected and
read by applicant tracking systems. The result depends a little on the browser: before v0.7 ships, a PDF is checked by
hand in Safari, headers and footers included.

---

## 054. The tailored CV's language is chosen when it is generated

- **Date:** 2026-11-30
- **Status:** Accepted

**Options.** The user chooses Spanish or English each time, with the posting's language proposed; or the CV follows
the language kairo-web is in.

**Decision.** The user chooses, and the posting's language is proposed: the web app guesses it from the description's
most common words, with no call to the model.

**Consequences.** A posting in English gets a CV in English while the app stays in Spanish. A wrong guess costs one
click. The language is saved with the CV.

---

## 055. Password resets and changes are recorded, and the user reads the record

- **Date:** 2026-12-01
- **Status:** Accepted

**Context.** Decision 026 left a limit: the admin can reset any account and sign in with the temporary password. A
notice at sign-in, as the backlog proposed, would be read by whoever signs in after the reset, which in a takeover is
the admin.

**Options.** A record of every reset and password change, kept for the user; the date of the last reset only, with a
notice; or documenting the limit only.

**Decision.** A record: `account_events` holds each reset by the admin and each change by the user, with its date,
written in the same transaction as the change. No route deletes or edits it, and no admin route reads it. The user
sees it on an Account activity page, and a notice on Today shows each reset until it is dismissed.

**Consequences.** A takeover leaves a trace the admin cannot clear through the app: once the user is back in, the
record shows a reset they did not ask for. Dismissing the notice hides the notice, not the record. Someone with direct
access to the database can still change it; that is outside what the app can enforce.

---

## 056. The demo data lives in its own account, created by a script

- **Date:** 2026-12-01
- **Status:** Accepted

**Options.** A script that creates a separate demo account; a script that fills an account the user names; or an
admin button that creates the demo account. For the AI features: no analysis or tailored CV in the demo, or
hand-written ones marked as simulated.

**Decision.** `pnpm seed:demo` creates a demo account and fills it with fictional jobs, tasks, contacts, learning items
and a CV, through the API's own services, so every rule applies. Run again, it deletes the demo account and creates it
anew; it never touches another account, and it refuses when no admin exists yet. The demo holds no AI output: the
analysis and the tailored CV are generated for real, when a key is set.

**Consequences.** Anyone can try Kairo in a minute without mixing fictional and real data. Without a key, the demo
shows the AI features' missing-key notice, as any account would. The demo data is committed and must stay fictional.

---

## 057. The demo account is marked on every page

- **Date:** 2026-12-01
- **Status:** Accepted

**Options.** A flag on the account and a "Demo" badge in the header; or only the account's name.

**Decision.** `users.is_demo`, true only for the account the seed creates, and a "Demo" badge in the header of every
page of that account.

**Consequences.** Fictional data is never mistaken for real data, as the rule on simulated content asks. It costs a
column, a field in `AuthUser` and a badge.

---

## 058. The target companies live in the database, added by their careers page

- **Date:** 2026-12-01
- **Status:** Accepted

**Context.** The Radar needs the list of companies to watch, which is personal data (CLAUDE.md, privacy).

**Options.** In the database, one list per user, managed from the app; or a git-ignored local file.

**Decision.** In the database (`radar_sources`), added from the Radar page by pasting the company's careers page on
Greenhouse, Lever or Ashby. Kairo reads the provider and the board's name from the URL and fetches the board once
before saving it, so a typo is caught at once.

**Consequences.** The list follows the same rules as every other record: one per user, isolation tests, nothing in the
repository. A company on another provider, or with its own careers site, cannot be added in v0.8.

---

## 059. New postings land in a Radar inbox, and one click adds them to the jobs

- **Date:** 2026-12-01
- **Status:** Accepted

**Context.** The roadmap said new postings land in Jobs as "to review". A large company can publish hundreds.

**Options.** A Radar inbox, where each posting is added to the jobs or dismissed; or straight into Jobs.

**Decision.** An inbox (`radar_postings`). **Add to jobs** creates the job "to review", with a new source, `radar`, and
the possible duplicates of decision 031; **Dismiss** hides it for good. Today shows how many postings are waiting.

**Consequences.** The jobs list holds only postings the user chose, so Metrics (v0.9) counts real choices, and can
tell the Radar's from the rest by their source. It costs one click per posting.

---

## 060. One Radar filter per user: title keywords and remote only

- **Date:** 2026-12-01
- **Status:** Accepted

**Options.** One filter for the whole Radar; a filter per company; or no filter.

**Decision.** One filter per user (`radar_settings`): words a title must contain (any of them; none means any title),
words that rule a title out, and **Remote only**, from what each board says (Greenhouse says nothing, so its location
must contain "remote"). Only postings that pass are stored.

**Consequences.** One place to tune, and an inbox without the roles that are not for the user. A filter change applies
from the next check on; postings skipped before arrive then, if they are still published.

---

## 061. The Radar checks once a day, at the first chance

- **Date:** 2026-12-01
- **Status:** Accepted

**Context.** Kairo runs on a laptop that is not always on.

**Options.** Every hour, check whether the last run is older than 24 hours; only a **Check now** button; or a cron at a
fixed hour.

**Decision.** `@nestjs/schedule` (the first-party package, 12.x, for NestJS 12; it brings the `cron` package): one
minute after the API starts and then every hour, every user whose last check is older than 24 hours is checked. A
**Check now** button runs it at any time. A per-user advisory lock keeps two checks from overlapping.
`RADAR_AUTO_CHECK=false` turns the schedule off.

**Consequences.** A check happens every day the API runs, whatever the hour. One new dependency. The API runs as a
single process, so the schedule needs no distributed lock.

---

## 062. Tests never call the real job boards

- **Date:** 2026-12-01
- **Status:** Accepted

**Decision.** As with Claude (decision 050), tests point the board clients at a fake job board server
(`test/fake-job-boards.ts`, and its copy in kairo-web's `e2e/`), through `RADAR_GREENHOUSE_URL`, `RADAR_LEVER_URL`
and `RADAR_ASHBY_URL`, which default to the real APIs. The schedule is off in tests.

**Consequences.** Tests are fast, stable and never reveal a company to a provider. The real boards are checked by hand
before each release, as Claude is.

---

## 063. Applications and responses come from the stage history

- **Date:** 2026-12-03
- **Status:** Accepted

**Context.** Metrics (v0.9) count applications and the response rate. Decision 028 kept every stage change with its
date for this.

**Options.** From the history: an application is a job that reached "applied" or later, and a response is any move
past it, a rejection included; the same, with only an interview counting as a response; or a field the user marks.

**Decision.** From the history. An application is a job whose history reaches `applied`, `interviewing`, `offer` or
`accepted`, dated by the first of those changes. A response is a later move to `interviewing`, `offer`, `accepted` or
`rejected`: a "no" is an answer too.

**Consequences.** Nothing new to record, and old jobs count too. A rejection without applying is not an application.
An answer the user never records as a stage change is not counted.

---

## 064. Metrics weeks are counted by the API, in the browser's time zone

- **Date:** 2026-12-03
- **Status:** Accepted

**Context.** A week, like a day (decision 035), depends on the user's time zone, which only the browser knows.

**Options.** The browser sends its time zone and the API groups by week; or the API sends each application's date and
the browser groups them, as Today does.

**Decision.** `GET /metrics` takes the browser's IANA time zone and counts weeks (Monday to Sunday) with PostgreSQL's
`AT TIME ZONE`.

**Consequences.** The counting rules stay in the API, with their tests, and the answer stays small. The web app
fetches the metrics from the browser rather than from a Server Component, since the server does not know the time zone.

---

## 065. Metrics cover the last 4, 12 or 26 weeks

- **Date:** 2026-12-03
- **Status:** Accepted

**Options.** A period to choose among 4, 12 and 26 weeks; always 12 weeks; or the whole history.

**Decision.** 4, 12 or 26 weeks, 12 by default, the current week included. Every figure is about the applications
made in the period; their responses count whenever they came.

**Consequences.** The last month and the last half year are one click away. A response to an application made before
the period does not count in it.

---

## 066. The weekly bars are drawn with HTML

- **Date:** 2026-12-03
- **Status:** Accepted

**Options.** Bars drawn with HTML and Tailwind; a chart library such as Recharts; or tables only.

**Decision.** HTML bars, one per week with its number, and the same data as a table for screen readers.

**Consequences.** No new dependency for one series of a few dozen bars. A richer chart would need its own decision.

---

## 067. A cover letter is written in parts, with the CV behind each claim

- **Date:** 2026-12-03
- **Status:** Accepted

**Context.** v0.10 has Claude write a cover letter for a posting. A letter speaks for the user, so whatever it says
about them must be true.

**Options.** A letter in parts (greeting, paragraphs, closing) with a list of each claim about the user and where it
comes from; the same parts without that list; or the letter as one free text.

**Decision.** Parts, as a structured output held to a schema (decision 049), with the evidence: every statement about
the user, each with its source in the CV or the user's note. The rules of decision 051 apply: nothing the CV or the
note does not show, and the contact details copied exactly.

**Consequences.** The user checks the letter claim by claim instead of rereading the CV against it. The parts are what
the edit form and the print page lay out. The evidence describes the letter as generated, not later edits.

---

## 068. An optional note gives Claude what the CV cannot

- **Date:** 2026-12-03
- **Status:** Accepted

**Options.** An optional note before generating: why this company, what to stress, who will read it; or only the CV,
the posting and its analysis.

**Decision.** An optional note of up to 1,000 characters, sent with the generation and saved with the letter, so
generating again starts from it. Claude treats it as the user's own words: a fact it may use, cited as "Your note".

**Consequences.** A letter can say why this company, which no CV does. Without a note the letter still comes out, more
general. The note is personal data: it lives only in the database and is sent to Claude with the rest.

---

## 069. The letter is copied as text or printed as a PDF

- **Date:** 2026-12-03
- **Status:** Accepted

**Options.** Copy as text and download a PDF; copy only; or the PDF only.

**Decision.** Both. **Copy text** puts the greeting, the paragraphs, the closing and the name on the clipboard, for a
form's cover letter field. **Download PDF** uses a print page like the tailored CV's (decision 053), with the sender's
details and the day at the top.

**Consequences.** Kairo covers both kinds of application form with no new dependency. The PDF depends a little on the
browser, as the tailored CV's does: one is checked by hand in Safari before v0.10 ships.

---

## 070. One cover letter per job, editable by parts

- **Date:** 2026-12-03
- **Status:** Accepted

**Options.** One letter per job, editable; every generation kept as a version to choose from; or one letter that can
only be generated again.

**Decision.** One letter per job, in `cover_letters`, editable: the greeting, each paragraph, the closing and the
sender's details, held to the same schema. Generating again replaces it; when the user edited it, the web app asks
first. As with the tailored CV (decision 052).

**Consequences.** A small fix costs nothing, and the user has the last word on every line. Earlier letters are not
kept, like analyses and tailored CVs (decision 046).

---

## 071. Both repositories are formatted with Prettier, at 120 columns

- **Date:** 2026-12-03
- **Status:** Accepted

**Context.** The code is written at 120 columns, but the API's Prettier configuration left the width at its default
of 80, so `pnpm format` would have rewrapped every file, and kairo-web had no formatter at all: about 40 of its lines
had grown past 120 columns.

**Options.** Prettier in both repositories with the same width; the long lines split by hand in kairo-web, with no
tool; or only the few long lines already noted.

**Decision.** Prettier in both, `printWidth: 120`. kairo-web gets `prettier` as a development dependency (no install
script) and a `pnpm format` script for its `.ts` and `.tsx` files; the shadcn/ui components and the generated API
types stay out, so their updates stay clean. The API also gets `pnpm typecheck`, since `pnpm build` leaves the tests
out and two type errors had slipped into them.

**Consequences.** One formatting pass touched about 45 files in each repository, without changing what the code does
(checked token by token). Comments and long strings are still split by hand, since Prettier leaves them as they are.

---

## 072. Lever's EU region is a Radar provider of its own

- **Date:** 2026-12-03
- **Status:** Accepted

**Context.** Lever hosts some companies in its EU region: their careers pages are on `jobs.eu.lever.co` and their
postings on `api.eu.lever.co`, with the same API and answer as the US region (Lever's postings-api README). The Radar
read the US region only (decision 058).

**Options.** A provider of its own, `lever_eu`, next to `lever`; a `region` column on every company; or no record at
all, asking the US host first and the EU host when it answers 404.

**Decision.** A provider of its own. Pasting a `jobs.eu.lever.co` page picks it; it is read from `api.eu.lever.co`
with Lever's parser, and the web app names it "Lever EU". The end-to-end tests point it at their fake boards with
`RADAR_LEVER_EU_URL`, like the other providers (decision 062).

**Consequences.** One enum value and no new column: the provider still says where to read and where the careers page
is. A board of the same name in each region is two companies. Undoing the migration removes the EU companies, since
PostgreSQL cannot drop an enum value from a type in use.

---

## 073. The jobs board drags with dnd-kit, and every card has a "Move to" menu

- **Date:** 2026-12-03
- **Status:** Accepted

**Context.** v0.11 adds a kanban board of the jobs (decision 030). Moving a card between columns has to work with a
mouse, on a phone and with the keyboard.

**Options.** `@dnd-kit/react` with a "Move to" menu on each card; the browser's own drag and drop with the same menu,
no dependency; or the menu alone, no dragging. `@dnd-kit/core` is dnd-kit's legacy line, and Atlassian's Pragmatic
drag and drop is listed as deprecated and declares no React version.

**Decision.** `@dnd-kit/react` (0.5.3 when chosen), pinned exactly since it is still 0.x: React 19, pointer and
keyboard sensors, no install script. Every card also has a **Move to…** menu with the other stages.

**Consequences.** Dragging works with a mouse, a finger and the keyboard; the menu covers screen readers and anyone who
would rather not drag. One more dependency, and a 0.x one: a newer version is read before it is taken.

---

## 074. The board is a view of the jobs page, kept in the URL

- **Date:** 2026-12-03
- **Status:** Accepted

**Options.** A **Table | Board** switch on `/jobs`, kept in the URL; or a page of its own, `/jobs/board`.

**Decision.** A switch on `/jobs`: `?view=board`, with the search and the sorting kept. The stage tabs stay with the
table, since each column of the board is a stage.

**Consequences.** One page, one header, one search for both views, and a board view that can be linked or bookmarked.

---

## 075. The board shows the open stages as columns, the closed ones folded

- **Date:** 2026-12-03
- **Status:** Accepted

**Options.** The five open stages as columns and the three closed ones (accepted, rejected, discarded) folded; all
eight as equal columns; or the five open ones alone.

**Decision.** To review, To apply, Applied, Interviewing and Offer as columns; Accepted, Rejected and Discarded as
narrow folded columns with their count, opened with a click. A folded column still takes a card.

**Consequences.** The board fits a normal screen, what is closed stays out of the way, and closing a job is still one
drag.

---

## 076. Cards keep the list's order, and moving changes only the stage

- **Date:** 2026-12-03
- **Status:** Accepted

**Options.** The list's order (most recent first, or the next follow-up first when chosen); or an order of the user's,
saved with a new position field.

**Decision.** The list's order, from `GET /jobs`. Moving a card calls `POST /jobs/:id/status`, as the job page does.

**Consequences.** No API change: the board sits on the v0.2 API, as decision 030 expected. A card cannot be placed by
hand within its column.

---

## 077. GitHub Actions runs every check in both repositories, with the actions pinned by commit

- **Date:** 2026-12-04
- **Status:** Accepted

**Context.** Both repositories are public and carry lint, formatting, type checks, unit tests and end-to-end tests,
but nothing ran them except the author's machine. The web app's Playwright suite needs the real API next to it
(decision 027) and a PostgreSQL database.

**Options.** For the web app: every check including Playwright, checking out `kairo-api` beside it; or every check but
Playwright, without the API. For the actions: pinned to a commit, with Dependabot proposing updates; or pinned to a
major tag such as `@v7`.

**Decision.** One `CI` workflow per repository, on every push to `main` and every pull request. The API runs lint,
formatting, types, Vitest, the end-to-end suite and `migration:check`, on a PostgreSQL service with the
`kairo_test` database. The web app checks out `kairo-api` from `main` beside it, as decision 003 lays them out, and
runs lint, formatting, types, Vitest and the whole Playwright suite on the same service; the report and traces of a
failure are kept a week. Every action is pinned to a commit with its version in a comment, as GitHub's security
guide advises, and Dependabot proposes their updates in one weekly pull request. The API declares its pnpm version in
`packageManager`, as the web app already did, so both install the same pnpm.

**Consequences.** A moved tag cannot change what runs. The web run takes about ten minutes and tests against the
API's `main`: a change that needs both repositories passes once the API's half is pushed, and an API change that
breaks the web app shows on the web app's next run. npm dependencies are still updated by hand.

---

## 078. An interview is a record of its own, at a moment in time

- **Date:** 2026-12-04
- **Status:** Accepted

**Context.** The Today module promises the upcoming interviews and their prep (`docs/IDEA.md`), but an interview was
only the `interviewing` stage of a job, with no day or time. Unlike a task's day (decision 033), an interview has an
hour, and the hour depends on the time zone.

**Options.** An `interviews` table, several per job; a "next interview" date and time on the job, like its next
follow-up; or a time added to tasks, some of them marked as interviews.

**Decision.** An `interviews` table: each one belongs to a job and its user, with `starts_at` as a `timestamptz`, an
optional duration, its kind (`screening`, `technical`, `behavioral`, `team`, `final`, `other`), its format (`video`,
`phone`, `in_person`), a location, notes for before and a debrief for after. Deleting the job deletes its interviews.
The browser shows the moment in its own time zone, as it picks its own day (decision 035).

**Consequences.** Every round is kept with what was learned from it, and Today can show the time of each. Tasks stay
calendar days. A canceled interview is deleted rather than marked: Kairo records the search, not the calendar.

---

## 079. Today shows the upcoming interviews, with the job's open tasks as their prep

- **Date:** 2026-12-04
- **Status:** Accepted

**Options.** Each interview with its job's open tasks, among them the analysis' topics turned into tasks (decision
047); a prep checklist of its own on each interview; or the interview alone, with the prep on the job page.

**Decision.** `GET /today` answers the interviews that started less than 24 hours ago or start later, of jobs in an
open stage. The browser puts them first in Today and Next 7 days, each card listing its job's open tasks and linking to
the job's analysis. The card only lists the tasks; they keep their checkboxes in their own sections.

**Consequences.** One place for pending work: what to prepare is a task, whether written by hand or taken from the
analysis. The prep cannot be told apart by round, which a note on the interview covers. The answer needs nothing new
for the prep, since the tasks are already in it.

---

## 080. Scheduling an interview offers to move the job to Interviewing

- **Date:** 2026-12-04
- **Status:** Accepted

**Options.** A checkbox in the scheduling form, checked by default, that moves the stage in the same step; the API
moving the job on every interview; or the interview and the stage kept apart.

**Decision.** `POST /jobs/:jobId/interviews` takes `moveToInterviewing`. With it, a job in `to_review`, `to_apply` or
`applied` moves to `interviewing` in the interview's transaction, through the jobs service, and the move is recorded
in the history (decision 028). A job in any other stage is left as it is. The form shows the checkbox, checked, only
for those three stages.

**Consequences.** The usual case takes one step, and Metrics counts the move (decision 063). The user can still keep
the stage, for instance when the "interview" is an informal chat. The flag never moves a job back or out of a closed
stage.

---

## 081. The interviewers are the job's contacts

- **Date:** 2026-12-04
- **Status:** Accepted

**Options.** One or more of the contacts linked to the job (decision 036), in an `interview_contacts` table; or a free
text field with the names.

**Decision.** `interview_contacts` links an interview to contacts linked to its job; any other contact answers 400
`contact_not_linked`. Someone new is added as a contact of the job first. Unlinking a contact from the job later keeps
it on the interviews it was in.

**Consequences.** The person carries their conversations, their reminders and now their interviews, and the job page
links to them. Adding an interviewer takes one more step when they are not a contact yet.

---

## 082. The redesign goes module by module, alongside the module review

- **Date:** 2026-12-07
- **Status:** Accepted

**Context.** With the roadmap done, each module is being reviewed by hand. The web app still has the stock shadcn/ui
look and a header that holds every section.

**Options.** Redesign each module when the review reaches it, after a shared base; finish the review first and
redesign everything afterwards; or stop the review and redesign every screen at once.

**Decision.** v0.13: first the base every page shares (the look, the sidebar, the palette and the shortcuts), then each
module when the review reaches it, Jobs first. Each module's hand test runs on its new design
(`docs/design/v0.13-redesign.md`).

**Consequences.** Each module is tested once, on the design it keeps, and results show early. For a while the modules
not yet reached keep their old content inside the new shell.

---

## 083. Navigation in a collapsible sidebar

- **Date:** 2026-12-07
- **Status:** Accepted

**Context.** The header of decision 044 holds six sections; My CV, Skills and Criteria hide in menus or pages, and on a
phone the sections are icons only.

**Options.** A sidebar that folds to icons and becomes a sliding sheet on a phone; or the header, more compact, with the
least used sections under **More**.

**Decision.** The shadcn/ui `Sidebar` component, with the sections grouped (Today; Search: Jobs, Radar, Contacts;
Preparation: Learning, My CV; Progress: Metrics) and the account menu of decision 044 at its foot. It folds to icons on
wider screens (kept in a cookie, Cmd+B toggles it) and is a sheet under 768 px. Supersedes 044.

**Consequences.** Every section is in view with its name, the page gains the header's height, and new sections fit.
The component brings `sheet`, `tooltip` and `skeleton` into `components/ui`, on `radix-ui`; no new package.

---

## 084. A sober, dense look

- **Date:** 2026-12-07
- **Status:** Accepted

**Options.** Sober and dense, like Linear or Vercel (neutrals, one accent, more on each screen); warm and airy, like
Notion (soft colors, more space); or bold (gradients, glass, a lot of color).

**Decision.** Neutral surfaces and one accent color, chosen from options shown side by side; Geist at 14 px in the app
with tabular figures; rows about 36 px high; thin borders over shadows; short transitions that respect
`prefers-reduced-motion`; light and dark both checked.

**Consequences.** More fits on each screen and the look stays quiet for daily use. It is a theme change in
`globals.css` plus spacing on each page, done as each module is reached.

---

## 085. A command palette with `cmdk`

- **Date:** 2026-12-07
- **Status:** Accepted

**Options.** The shadcn/ui `Command` component, built on `cmdk` (MIT, no install scripts, used by Vercel and Linear);
or a palette written by hand on the existing `Dialog`.

**Decision.** `cmdk` through shadcn/ui, in a dialog opened with Cmd+K (Ctrl+K): go to any page, create a job, contact
or learning item, find the user's jobs and contacts through the API's own search, and switch the theme or language.

**Consequences.** Filtering, arrow keys and screen reader announcements come built and tested. One new dependency,
`cmdk`, which brings four small `@radix-ui` packages.

---

## 086. Keyboard shortcuts with a small hook of our own

- **Date:** 2026-12-07
- **Status:** Accepted

**Options.** A small hook of our own; or a library such as `react-hotkeys-hook`.

**Decision.** A hook in kairo-web, with a pure matcher tested in Vitest: Cmd+K, Cmd+B, `/`, `n`, `g` followed by a
section's letter, `?` and Esc. Keys without a modifier never fire while typing or with a dialog open; they read
`event.key`, so they work on Spanish and English layouts. `?` lists them.

**Consequences.** No new dependency for a dozen keys, and the rules for when they fire are ours and tested. A larger
set later may justify a library.

---

## 087. The job in a side panel with its own URL

- **Date:** 2026-12-07
- **Status:** Accepted

**Options.** Next.js intercepting routes in a parallel `@panel` slot, so the panel has the job's URL; or a panel kept in
the browser's state only.

**Decision.** Intercepting routes: from the list or the board a job opens in a `Sheet` from the right at `/jobs/:id`,
Back or Esc closes it, and a direct visit or a reload shows the full page. The panel reuses the page's own sections.

**Consequences.** Reviewing several jobs in a row keeps the list in place, and links, Back and reloads behave as
expected. The jobs folder gains a layout, a `@panel` slot and its `default.tsx`.

---

## 088. Inline edits of the stage and the follow-up in the jobs table

- **Date:** 2026-12-07
- **Status:** Accepted

**Options.** Edit the stage and the next follow-up from the table; or only from the job's page, as now.

**Decision.** The stage badge is a select that moves the job through `POST /jobs/:id/status` (decision 028); the
follow-up opens a popover with a date, a note and **Clear**, saved through `PATCH /jobs/:id`. Both are optimistic and
go back with a message when the API refuses.

**Consequences.** The two changes made most often take one click from the list, and every move is still recorded in the
job's history.
