# BAGv2 – Permit Checker for Business Premises (Vienna)

[![CI](https://github.com/lorenz00k/BAGv2/actions/workflows/ci.yml/badge.svg)](https://github.com/lorenz00k/BAGv2/actions/workflows/ci.yml)
[![Security](https://github.com/lorenz00k/BAGv2/actions/workflows/security.yml/badge.svg)](https://github.com/lorenz00k/BAGv2/actions/workflows/security.yml)

Founders in Vienna often do not know whether their premises need a trade-law permit (*Betriebsanlagengenehmigung*). BAGv2 asks a short series of questions and tells them whether the premises are exempt under the 2nd GFVO (*2. Genehmigungsfreistellungsverordnung*), need a permit or need an individual assessment, with the reasons and next steps.

> This tool gives orientation, not legal advice!

<p align="center">
  <img src="docs/screenshots/checker.png" alt="Compliance checker flow" width="500">
</p>
<p align="center">
  <img src="docs/screenshots/address-checker.png" alt="Compliance checker flow" width="800">
</p>
<!-- TODO: live demo link, only once the site is actually live -->

## Features

- **Compliance checker:** guided questionnaire that classifies the premises (exempt, permit needed, individual assessment) with reasons, next steps and document hints.
- **Anonymous first:** start without an account. The session is stored behind a random cookie and only a hash of it is kept in the database. After login or registration the check is merged into the account.
- **My checks:** logged-in users see their earlier checks, can open a saved result or resume a draft.
- **Address checker:** map-based check of an address (MapLibre GL, Vienna GIS data). It looks for schools, hospitals and other buildings nearby that can make a trade-law permit harder to get.
- **Funding check:** short yes/no questionnaire with knock-out criteria that estimates a funding quota and grant amount. *(Prototype code, runs in the browser only.)*
- **Document assistant:** step-by-step wizard for the business description (*Betriebsbeschreibung*, form 005-2 of MA 36) with PDF export. *(Prototype code, runs in the browser only.)*
- **Accounts:** registration with email verification, login, password reset, session management and rate limiting.
- **Multilingual-ready:** next-intl routing for eight locales (`de`, `en`, `sr`, `hr`, `tr`, `it`, `es`, `uk`). So far only the German translations exist.

## Tech stack

| Area | Choice |
|---|---|
| Frontend | Next.js 16, React 19, Tailwind CSS 4, next-intl, MapLibre GL |
| Backend | Hono, TypeScript, Zod, pino (logging) |
| Database | PostgreSQL 16, Drizzle ORM and migrations |
| Cache / rate limits | Redis 7 (shared counters, required in production) |
| Email | Resend (verification and password reset) |
| Auth | Argon2 password hashes, HttpOnly cookie sessions |
| API contract | OpenAPI (`openapi/checker.yaml`): frontend types via openapi-typescript, backend Zod schemas via Hey API |
| Tests | Vitest (unit and integration against a test Postgres/Redis) |
| CI | GitHub Actions: lint, typecheck, build, tests |
| Security | GitHub Actions: npm audit, secret scan (gitleaks), dependency review |

## Getting started

Requirements: Docker. For local development also Node.js 22.

### Run everything with Docker

```bash
cp .env.example .env                      # POSTGRES_PASSWORD for docker compose
cp backend/.env.example backend/.env      # API settings (Resend key, frontend URL, ...)
docker compose up --build
```

| Service | URL |
|---|---|
| Frontend | http://localhost:3001 |
| API | http://localhost:3000 (`/health`, `/ready`) |
| PostgreSQL | localhost:5433 |

Compose starts the services in dependency order: PostgreSQL and Redis must be healthy, then the one-off `migrate` service applies the Drizzle migrations, and only after it finished successfully the API starts. The frontend starts once the API is healthy.

### Local development (hot reload)

```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

docker compose up -d db                   # PostgreSQL on localhost:5433

cd backend
npm install
npm run db:migrate
npm run dev                               # API on http://localhost:3000

cd ../frontend
npm install
npm run dev                               # app on http://localhost:3001
```

`POSTGRES_PASSWORD` in `.env` must match the password inside `DATABASE_URL` in `backend/.env`. The database only takes the password when its volume is created for the first time.

With `NODE_ENV=development` (the default) the rate limiters are switched off. `REDIS_URL` is only needed in production.

After changing `openapi/checker.yaml`, regenerate with `npm run openapi` in `frontend/` (client types) and in `backend/` (Zod schemas). CI fails when the generated backend schemas are out of date.

## Tests

```bash
cd backend
npm test                                  # unit tests
docker compose up -d db-test redis-test   # test database and Redis (in memory)
npm run test:integration                  # integration tests
```

The rule engine has table-driven tests (`tests/unit/services/`), each case references the paragraph of the 2nd GFVO it checks. 

CI runs lint, typecheck, build, and the unit and integration tests on every pull request. A separate security workflow runs npm audit, a secret scan (gitleaks) and a dependency review. It runs on pull requests, on pushes to main and weekly, because new advisories appear without any code change.

## Architecture

![Component diagram](docs/diagram/component.svg)

The browser talks to two things: the Next.js frontend, which serves the pages and the Hono backend, which exposes a REST API. The frontend never proxies API calls. The browser calls the API directly with `fetch` and sends its session cookie along, so CORS is configured explicitly. Because the cookies use `SameSite=Lax`, frontend and API must run on the same site in production (for example `example.at` and `api.example.at`).

### Request flow (anonymous compliance check)

1. **Frontend:** the wizard (`useComplianceChecker`) calls a typed API client generated from the OpenAPI contract in [`openapi/`](openapi/).
2. **Middleware:** the request passes through the logger, CORS, and the rate limiter before it reaches a route.
3. **Route** (`routes/checker.ts`): reads the session cookie, validates the body with the Zod schemas generated from the OpenAPI contract, and delegates the work.
4. **Service:** `evaluate()` applies the GFVO rules as a pure function (no database, no HTTP). `checkerSessionRepo` handles persistence with Drizzle.
5. **PostgreSQL:** answers and results are stored per session.

When a user logs in or registers, the anonymous check is merged into their account.

### Design decisions
- **Hono as the web framework.** Chosen because it is simple to use and fully typed: routes, middleware and the request context carry types, so mistakes show up at compile time.
- **Drizzle ORM with generated SQL migrations.** The table schema is written in TypeScript, and `drizzle-kit generate` produces plain SQL migration files from it (`backend/drizzle/`). Queries are typed against the schema, so a renamed column breaks the build instead of production. Drizzle stays close to SQL, which keeps queries easy to read.
- **Server-side cookie sessions instead of JWT.** Cookie sessions were the
  simplest way to start, and they have a useful side effect: a session can be
  revoked immediately (logout, password change, "log out everywhere"), which
  stateless JWTs cannot do without extra bookkeeping. Only a SHA-256 hash of
  the session ID is stored, so a database leak does not hand out valid
  sessions and the session is rotated on login. The cost is one database
  lookup per authenticated request and a dependence on `SameSite=Lax`.
- **Anonymous first.** Visitors can use the checker without an account, which
  keeps the entry barrier low for new users. The checker has its own session
  cookie (`sid`), separate from the login session and the anonymous check is
  merged into the account on login or registration. Two session types mean
  more code than one, and the merge has to be safe against failures halfway
  through (it runs in a transaction).
- **Pure compliance rules.** The legal rules are plain functions without
  database or HTTP access, because that makes them the easiest part of the app
  to test. Tests are tables of inputs and expected results, and each case
  names the paragraph of the 2nd GFVO it checks. The result carries a
  `rulesVersion`, so a stored result can be traced back to the rule set that
  produced it when the rules change.
- **The browser calls the API directly.** There is no Next.js proxy in between,
  which keeps the setup simple: one less hop and no extra code. The price is
  explicit CORS configuration and the requirement that frontend and API run on
  the same site in production (for example `example.at` and `api.example.at`),
  otherwise browsers block the `SameSite=Lax` cookies.
- **OpenAPI contract for the checker, spec-first.** The checker endpoints are
  described in `openapi/checker.yaml`, which is the single source of truth for
  the request, response and errors shapes. The frontend generates its typed client from it (openapi-typescript) and the backend generates its Zod schemas from it ([Hey API](https://heyapi.dev/)). A change to the contract shows up as a compile error in the client and as changed validation in the backend. Zod
  stays for runtime validation, because TypeScript types do not exist at
  runtime. Hey API's Zod plugin does not turn `additionalProperties: false`
  into a strict schema, so unknown fields would be stripped silently. A small
  resolver in `backend/openapi-ts.config.ts` emits `z.strictObject()` instead,
  guarded by a unit test and by a CI check that regenerates the schemas and
  fails on any diff. Business rules such as conditionally required fields stay
  in code, since the contract describes the shape of the data, not behavior.
- **Errors as problem details (RFC 9457).** Every error of the checker API has
  the same shape: `application/problem+json` with `type`, `title`, `status`,
  an optional `detail` and, for validation failures, an `errors` list of
  `{ path, message }`. The shape is part of `openapi/checker.yaml`, so the
  generated client types and the Zod schemas both know it. Routes and
  middleware do not build error responses. They throw (`HTTPException`, or
  `ValidationFailedError` for field errors) and one error handler turns
  whatever was thrown into the response (`toProblem` in
  `backend/src/errors/problem.ts`). That keeps the format in one place, never
  leaks the message of an unexpected error (a 500 has no `detail`) and logs
  only server errors. Services stay free of HTTP: they throw domain errors
  such as `CheckNotFoundError`, which the handler maps to a 404. Unknown
  routes and the rate limiter go through the same handler.
- **Rate limiting with Redis and an in-memory fallback.** Limits on login,
  registration and password reset slow down brute-force and abuse. Counters
  are kept in Redis so that several API instances share them, which in-memory
  counters cannot do, and they survive a restart. I also wanted to learn Redis.
  If Redis is unreachable, the limiter falls back to per-instance memory
  instead of failing the request. That keeps the API available, but limits are
  looser during an outage.


### Known trade-offs

- **Layering:** the checker follows a layered structure (route → service → repository). The simple CRUD routes (`accounts`, `checks`, `user`) query the database directly because they contain almost no business logic. If they grow, they should move into services as well.
- **API contract:** `openapi/checker.yaml` only describes the four checker endpoints. Auth, accounts, checks, user and Vienna GIS have no contract and use a hand-written client and are not validated against a spec, so their request and response shapes can drift. The generator is pre-1.0 and pins dependencies with known advisories, so `backend/package.json` carries `overrides` until Hey API updates them.
- **Error format:** the checker endpoints and the shared middleware (login check, rate limit, unknown routes) answer with problem details. A few routes (for example `checks`, `user` and `viennagis`) still build their own `{ error: ... }` bodies. The frontend's `ApiError` reads both formats until those routes are migrated together with their contract.
- **User enumeration on registration:** `POST /api/auth/register` answers `400` for an already registered email, so a client can check whether an address has an account. Login does not have this problem: unknown email and wrong password give the same answer. Hiding it on registration needs a generic answer, no automatic login and a mail to both new and existing addresses, which worsens the sign-up experience. For now the register endpoint is limited to 3 requests per hour per client instead.
- **Translations:** the locale routing exists for eight languages, but only German is translated.
- **Prototype tools:** the funding check and the document assistant come from the first prototype and run entirely in the browser, without a backend or tests. They are being migrated step by step to the same structure as the compliance checker (typed API, pure rule functions, tests).

## Containers and operations

- **Multi-stage images** for backend and frontend. The backend image is built in stages (dependencies, compile, production-only dependencies, runtime), so the runtime image contains no dev dependencies or sources. The frontend uses Next.js `standalone` output.
- **Non-root:** the runtime and migration containers run as the `node` user.
- **Migrations** are a separate `migrate` image target that runs as a one-off job before the API starts, instead of running inside the API process.
- **Health and readiness:** `GET /health` tells that the process is alive. `GET /ready` checks the database connection and answers `503` while the server shuts down. The compose healthcheck of the API uses `/ready`.
- **Graceful shutdown:** on `SIGTERM`/`SIGINT` the API reports "not ready", stops accepting connections, finishes running requests and closes the database connections. If this takes longer than 8 seconds it exits on its own, before Docker's 10-second `SIGKILL`.
- **Rate limiting:** every sensitive endpoint has its own limit (for example login: 5 per 15 minutes), plus a global limit. Counters live in Redis, which is required when `NODE_ENV=production`. If Redis fails at runtime, the limiter falls back to in-memory counters per instance instead of taking the API down. The limiters are off in `NODE_ENV=development`.

## Project structure

```
backend/    Hono API, Drizzle schema and migrations, tests
frontend/   Next.js app (app router, feature folders, i18n messages)
openapi/    API contract of the checker
docs/       Architecture diagram (PlantUML source and rendered SVG)
.github/    CI and security workflows
```

## License

Apache License 2.0, see [LICENSE](LICENSE).