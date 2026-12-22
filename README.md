# Nirmol server

Express API for Nirmol, a waste collection and recycling platform. The website lives in [nirmol-client](https://github.com/TanimSec/nirmol-client).

**Status:** in development. Accounts, tokens, roles and operator creation work. Collection requests, payments and statistics are next.

## Built with

Express 5, TypeScript, MongoDB with Mongoose, Better Auth, jose and Zod. Tests use Vitest and Supertest.

## Run it

Needs Node 22 or newer and a MongoDB replica set, such as a free Atlas cluster.

```bash
npm install
cp .env.example .env   # then fill in the values
npm run seed:admin     # creates the first admin from ADMIN_EMAIL and ADMIN_PASSWORD
npm run dev
```

The server refuses to start if a variable is missing. The first test run downloads a MongoDB binary of about 840 MB.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on port 5000 |
| `npm test` | Tests on an in-memory database |
| `npm run typecheck` | Type check |
| `npm run lint` | Lint |

## Endpoints

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/health` | Anyone |
| GET, PATCH | `/api/me` | Any signed-in user |
| POST | `/api/admin/operators` | Admin |

Responses look like `{ "success": true, "message": "...", "data": ... }`.
