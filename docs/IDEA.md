# Kairo: product idea

## The name

*Kairos* is Greek for "the right moment", as opposed to *chronos*, clock time. Luck is being prepared when the
opportunity arrives: Kairo keeps me prepared (Learning, AI analysis, CV) and makes sure I notice the opportunity
and act on it in time (Radar, Jobs, Today).

## Problem

Looking for a well-paid remote job means applying to many postings at once, and it is easy to lose track:
which stage each application is in, who I talked to at each company, when to follow up, what each role asks for,
how to prepare if I move forward, and what to study to close the gaps. On top of that, new postings at the
companies I care about show up and get filled before I notice them.

## Who it is for

Me first: Kairo is the tool I use every day for my own job search, and it is also a portfolio project.
It supports several accounts, so I can lend it to a friend and see if it helps them too.
Real data never leaves the machine it runs on.

## Core idea

Every screen answers one question: **what should I do today to get closer to my goal?**

The goal is concrete: a role that meets my criteria (salary target, fully remote, working hours and time zone
that fit my current commitments, contract type). Each posting is measured against those criteria.

## Modules

| Module | What it does | How it connects |
|---|---|---|
| **Accounts** | Login and two roles: `admin` manages accounts, `user` uses the app. The first account to register becomes admin; after that, only the admin creates accounts | Every other module reads the current user. The admin manages accounts but cannot see anyone's data |
| **Jobs** | Track every posting through stages (to review, to apply, applied, interviewing, offer, accepted, rejected, discarded) and compare it with my criteria | The center: every other module feeds from it |
| **Today** | What I have to do today | Pulls in due follow-ups, upcoming interviews and their prep, manual tasks and one study item |
| **Contacts** | Who I talked to at each company and when to write again | Follow-up reminders show up in Today |
| **Learning** | Videos, courses, articles and side projects to work on, with status and the skill each one trains | Later, skill gaps found in postings become study items |
| **AI analysis** | What a posting asks for, how my CV compares, how to prepare | Feeds Learning and interview prep in Today |
| **CV** | A version tailored to each posting, Harvard format, exportable to PDF | Uses each posting's analysis |
| **Radar** | Daily check of target companies' public job feeds (Greenhouse, Lever, Ashby) | New postings land in a Radar inbox; one click adds them to Jobs as "to review" |
| **Metrics** | Applications per week, response rate, results by source, with vs. without a contact | Shows what is working |

## Scope rule

> If it does not help me get a job or grow professionally, it does not go in.

Professional growth includes personal branding (for example, a LinkedIn post to write or a pitch to practice).
Personal life (exercise, habits, errands) stays in other tools.

## Principles

- **Each version is usable end to end.** No half-built features.
- **Every record belongs to a user.** Jobs, tasks, contacts, learning items, everything is scoped to its owner,
  and no query returns another user's data.
- **The core works without AI.** AI adds value on top of a tracker that already works.
- **Model output is untrusted input.** It is validated before anything is saved.
- **Personal data stays out of the repo.** It lives only in the database of the machine Kairo runs on.
- **Installable.** It can be added to the macOS Dock (Safari "Add to Dock") and used like a desktop app.

## Non-goals

- Public deployment, for now. Kairo runs locally.
- Scraping or automating LinkedIn, in any form.
- Applying to jobs automatically.
- Tracking personal life outside work and professional growth.

## Roadmap

| Version | Scope |
|---|---|
| v0.1 | Accounts: login, roles, admin creates accounts |
| v0.2 | Jobs: capture, stages, next follow-up, criteria |
| v0.3 | Today: manual tasks and due follow-ups |
| v0.4 | Contacts per job and follow-up reminders |
| v0.5 | Learning: videos, courses and projects, entered by hand |
| v0.6 | AI analysis of a pasted posting against the CV |
| v0.7 | Tailored CV in Harvard format, PDF export |
| v0.7.1 | Small items: users told when the admin resets their password, a demo seed, the PDF's contact line |
| v0.8 | Radar over public job feeds |
| v0.9 | Weekly metrics |
| v0.10 | Cover letters, written by Claude from the CV, the posting and its analysis |
| v0.10.1 | Small items: the code style held at 120 columns, old type errors in the API tests, the two flaky end-to-end tests, Lever boards hosted in Europe |
| v0.11 | Jobs board: a kanban view of the jobs by stage, with drag and drop, on top of the v0.2 API (decision 030) |
| v0.12 | Interviews: each round with its day, time and interviewers, and the upcoming ones on Today with their prep |
| v0.13 | Redesign: a sidebar, a denser and calmer look, a command palette, keyboard shortcuts, the job in a side panel and inline edits; built module by module alongside the module review |

The roadmap is a living document. New modules are welcome when they pass the scope rule.

## Ideas backlog

New ideas land here first, so they never interrupt the version in progress. When a version ships, the backlog
is reviewed and each idea is either scheduled into the roadmap or dropped.

- **Radar trends** (raised 2026-12-07, during the module review). Show where the roles at the user's companies are
  moving, such as fewer frontend roles and more Forward Deployed Engineer ones, to help decide what to study and which
  roles to aim for.
  - **Keep every posting.** Each check already downloads every published posting of a company, then drops the ones
    that miss the filter (decision 060), so trends from what is stored would only echo the filter. Store every new
    posting, marked by whether it passes; the inbox shows only the marked ones, and a filter change can re-sort it at
    once. Boards only list what is published today, so history starts the day this lands: worth shipping early, even
    before the trends screen.
  - **New means not seen before**, by `first_seen_at`, not the board's date: the laptop may be off for days, and
    Greenhouse falls back to `updated_at` when `first_published` is missing.
  - **Roles to watch**: a list the user edits ("Forward Deployed", "Frontend", "SRE"), apart from the filter. Without
    AI, new postings per week for each role.
  - **With AI**: the skills the descriptions of a watched role ask for, and how they change month to month. Each
    posting is analyzed once and only for watched roles, to keep the cost down.
  - **Limit**: the trends cover the companies the user follows, not the whole market.
