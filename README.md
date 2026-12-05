# Kairo API

[![CI](https://github.com/Skared123/kairo-api/actions/workflows/ci.yml/badge.svg)](https://github.com/Skared123/kairo-api/actions/workflows/ci.yml)

Kairo is a job search companion: track applications, get prepared, and act on the right opportunity in time.
This repository is the API. The web app lives in `kairo-web`.

> **Status:** v0.12 Interviews. Accounts, with a record of every password reset and change that only the user reads;
> every job posting tracked through its stages (moved from the web app's table, job page or board), with its history,
> the next follow-up, a comparison with the user's criteria and a warning about possible duplicates, and its interviews,
> each round with its day, time, kind, format, place, interviewers and debrief; tasks, optionally linked to a job;
> contacts, linked to any number of jobs, with a log of conversations and a next follow-up; learning items (videos,
> courses, articles, books and projects) with their status and the skills they train, one of them marked as the study
> focus; and the user's CV as text, which Claude compares with a job's description (the fit, each requirement met or
> missing, and the topics to prepare), tailors to it in the Harvard format, editable by sections, and turns into a cover
> letter for it, with the user's optional note and the source of every claim it makes. `GET /today` returns the coming
> interviews, the open tasks, the follow-ups of jobs and contacts, the study focus and the count of the Radar's new
> postings, for the user's Today screen. The Radar checks the target companies' public job boards on Greenhouse, Lever
> (in its US and EU regions) and Ashby every day and keeps what passes the user's filter in an inbox, from which a
> posting becomes a job with one click. `GET /metrics` counts, from the jobs' stage history and in the user's time zone,
> the applications per week of the last 4, 12 or 26 weeks, the response rate, the interviews, the offers and the median
> days to respond, and the results by source and with or without a contact. `pnpm seed:demo` creates a demo account with
> fictional data.
> The product idea, modules and roadmap are in [`docs/IDEA.md`](docs/IDEA.md).

## Stack

- [NestJS 12](https://docs.nestjs.com) (ESM, Vitest, oxlint) on Node.js 22+
- PostgreSQL 18 in Docker, through [TypeORM 1.x](https://typeorm.io) with reviewed migrations
- [zod 4](https://zod.dev) for request validation, environment variables and the OpenAPI schemas
- [`@nestjs/authentication`](https://docs.nestjs.com/security/authentication) (cookie sessions) and
  [`@nestjs/authorization`](https://docs.nestjs.com/security/authorization) (policies, deny by default)
- [`@anthropic-ai/sdk`](https://github.com/anthropics/anthropic-sdk-typescript) for the AI analysis, with a
  structured output validated against a zod schema
- [`@nestjs/schedule`](https://docs.nestjs.com/techniques/task-scheduling) for the Radar's daily check

Every choice and its alternatives are recorded in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Requirements

- Node.js 22 or later
- pnpm 10 or later (the only package manager this project uses)
- Docker, for PostgreSQL

## Getting started

```bash
pnpm install
cp .env.example .env
pnpm db:up
pnpm migration:run
pnpm start:dev
```

- **Ports.** PostgreSQL is published on `DB_PORT` (5432 by default). If another project already uses it, set
  `DB_PORT` in `.env` to a free port and use the same port in `DATABASE_URL` and `TEST_DATABASE_URL`.
- **The API** listens on `http://localhost:4000`. Swagger UI is at
  [`/docs`](http://localhost:4000/docs), and the OpenAPI document at `/docs/openapi.json`.
- **The first account** becomes the admin. Until it exists, `GET /auth/setup` answers `{ "needsSetup": true }`, and
  `POST /auth/setup` creates it and signs it in:

  ```bash
  curl -X POST http://localhost:4000/auth/setup \
    -H 'Content-Type: application/json' \
    -d '{"name": "Ada Lovelace", "email": "ada@example.com", "password": "choose one"}'
  ```

  After that, the endpoint is closed for good, and only the admin creates accounts.

## Demo account

`pnpm seed:demo` creates an account to try Kairo with, filled with fictional jobs, interviews, tasks, contacts, learning
items and a CV, dated from the day it runs; its jobs' history spans the past eleven weeks, so Metrics has something to
show. It prints the email, `demo@kairo.example`, and a temporary password, changed at the first sign-in. The web app
marks the account with a **Demo** badge on every page (decisions 056 and 057).

- **It needs the admin first**, so the demo account never becomes the first account, and it never touches any other.
- **Run again**, it deletes the demo account with all its data and creates it anew.
- **No AI output:** the demo holds no analysis or tailored CV. They are generated for real, when a key is set.

## AI features

The analysis of a job against the CV, the tailored CV and the cover letter are optional: everything else works without
them. To turn them on, set `ANTHROPIC_API_KEY` in `.env` with a key from the
[Claude Console](https://platform.claude.com/settings/keys), and restart the API. `ANTHROPIC_MODEL` picks the model,
`claude-opus-5-5` by default.

- **What leaves the machine:** each analysis, tailored CV or cover letter sends the job's company, title and
  description and the user's CV (and, for a tailored CV or a cover letter, the job's analysis; for a cover letter, the
  user's note) to the Anthropic API, and nothing else. None of it is logged.
- **What it costs:** one call each, roughly ten to fifteen US cents with today's prices.
- **What is saved:** only an answer that passes its schema; a refusal, a cut-short answer or an invalid one saves
  nothing (decision 047). The text the model writes is data: it creates nothing until the user clicks.
- **Nothing invented:** the tailored CV may choose, reorder and reword only what the CV says, and lists what it
  changed and why (decision 051). Every claim a cover letter makes about the user comes from the CV or the note, and
  the letter lists each one with its source (decision 067). The user still checks both before sending them.

## Radar

The Radar watches the companies the user adds by pasting their careers page on
[Greenhouse](https://docs.greenhouse.io/job-board.html), [Lever](https://github.com/lever/postings-api) (its US
region, `jobs.lever.co`, or its EU region, `jobs.eu.lever.co`) or
[Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api), whose public job board APIs need no key
(decisions 058 to 061 and 072).

- **When it checks:** one minute after the API starts and then every hour, it checks every user whose last check is
  older than 24 hours, so a laptop that was off catches up at the first chance. **Check now** runs it at any time.
  `RADAR_AUTO_CHECK=false` in `.env` turns the daily check off.
- **What it keeps:** only postings that pass the user's filter (title keywords and remote only), each once, so a
  dismissed one never comes back. Postings a board stops listing are marked as no longer published.
- **What leaves the machine:** one request per company to its provider's public API, which learns that someone read
  that board, and nothing about the user. The list of companies lives only in the database.
- **What the boards send is untrusted input:** parsed against a schema per provider, cut to a job's limits, links kept
  only when `https`, and shown as text.

## Metrics

`GET /metrics?weeks=12&timeZone=America/Mexico_City` is computed on request from what the user already records, the
history of each job's stages, and never stored (decisions 063 to 065; the design is in
[`docs/design/v0.9-metrics.md`](docs/design/v0.9-metrics.md)).

- **An application** is a job moved to Applied or a later stage, dated by the first such move. **A response** is a
  later move to Interviewing, Offer, Accepted or Rejected: a "no" is an answer too.
- **Weeks** run Monday to Sunday in the time zone the web app sends, the browser's own. The period is the last 4, 12
  or 26 weeks, the current one included, and every number is about the applications made in it.
- **A job with a contact** has one linked to it now: when the link was made is not recorded.

## Editor

`kairo.code-workspace` opens `kairo-api` and `kairo-web` together in VS Code or an editor built on it, such as
Antigravity, with both repositories cloned side by side. Its tasks (**Terminal → Run Task…**) start the database, the
API and the web app, run the tests and regenerate the web app's API types. **Kairo: start all** starts everything.

## Accounts and security

- **Sessions** live in PostgreSQL and travel in an `HttpOnly` cookie, `__Host-sid`. They last 14 days, or end after
  3 days without use.
- **Every route requires a session** unless it is explicitly public, and **every route declares who may call it**.
  A route without a declaration is denied.
- **The admin manages accounts** (`/admin/users`): creates them with a temporary password shown once, changes roles,
  deactivates and reactivates them, and resets forgotten passwords. The admin never sees what users keep in the app.
- **Every password reset and change is recorded** for the account's user, who reads it in `GET /account/activity`
  (the web app's Account activity page); a reset shows a notice until the user dismisses it. No route edits or deletes
  the record, and the admin cannot read it, so a reset the user did not ask for gets noticed (decision 055).
- **A temporary password must be changed** at the first sign-in. Until then, every route but `GET /auth/me`,
  `POST /auth/password` and `POST /auth/sign-out` answers 403 with `error: "password_change_required"`.
- **Browsers** may call the API only from `WEB_ORIGIN` (kairo-web, `http://localhost:3000` by default): CORS allows
  that origin alone, and state-changing requests from any other site are refused.

## Scripts

| Script | What it does |
|---|---|
| `pnpm start:dev` | Runs the API and restarts it on changes |
| `pnpm build` | Compiles to `dist/` |
| `pnpm lint` | oxlint, with type-aware rules |
| `pnpm typecheck` | Type-checks the code and the tests; `pnpm build` compiles the code alone |
| `pnpm format` | Formats the code and the tests with Prettier, at 120 columns; `pnpm format:check` only checks |
| `pnpm test` | Unit tests |
| `pnpm test:e2e` | End-to-end tests against the `kairo_test` database (see below) |
| `pnpm db:up` / `pnpm db:down` | Starts or stops the PostgreSQL container |
| `pnpm migration:generate src/database/migrations/Name` | Generates a migration from the entity changes |
| `pnpm migration:run` / `pnpm migration:revert` | Applies the pending migrations, or reverts the last one |
| `pnpm migration:check` | Fails when the entities and the migrations disagree |
| `pnpm seed:demo` | Creates the demo account, or starts it over (see [Demo account](#demo-account)) |

## Tests

```bash
pnpm test
pnpm test:e2e
```

End-to-end tests boot the real application against `kairo_test`, a second database in the same container. They
build the app and migrate that database first, and empty it before each test, so the database must be up
(`pnpm db:up`). The tests refuse any database whose name does not end in `_test`, so development data is never
touched.

They never call Claude: every end-to-end test runs with a fake key against a fake Anthropic server
(`test/fake-anthropic.ts`), even when `.env` holds a real key (decision 050). Nor do they read a real job board: the
Radar reads fake ones (`test/fake-job-boards.ts`), and its daily check is off (decision 062).

`kairo_test` is created the first time the container starts with an empty volume. On a volume created before that,
create it once:

```bash
docker exec kairo-db createdb -U kairo -O kairo kairo_test
```

GitHub Actions runs lint, formatting, types, both test suites and `migration:check` on every push to `main` and every
pull request (`.github/workflows/ci.yml`, decision 077).

## Project layout

```
src/
  auth/        sign-in, sessions and the password-change rule
  users/       the User entity and the admin's account management
  account-activity/ the record of password resets and changes each user reads
  jobs/        job postings, their stages and history, the criteria and duplicate detection
  interviews/  each job's interview rounds, their interviewers and debriefs
  tasks/       the user's tasks, optionally linked to a job
  contacts/    the user's contacts, their links to jobs and the conversation log
  learning/    the user's learning items, their skills and the study focus
  cv/          the user's CV as text
  ai/          the call to Claude every AI feature shares, and GET /ai/status
  analysis/    the AI analysis of a job against the CV: its schema and prompt
  tailored-cv/ the CV tailored to a job in the Harvard format: its schema, prompt and edits
  cover-letters/ the cover letter for a job, from the CV and the user's note: its schema, prompt and edits
  radar/       the Radar: the job board clients, the companies, the filter, the check, the inbox and the schedule
  today/       GET /today: coming interviews, open and recently done tasks, the follow-ups, the focus and the Radar
  metrics/     GET /metrics: applications per week, responses, and the results by source and with or without a contact
  config/      environment variables, validated at startup
  database/    TypeORM options, naming strategy, migrations and the demo seed
test/          end-to-end tests and their helpers
docs/          product idea, decisions and designs
```

## License

Copyright (c) 2026 Raymundo Sanchez. All rights reserved. The code is public to read, but it is not licensed
for reuse, copying or distribution.
