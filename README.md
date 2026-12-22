# Nirmol server

Express API for Nirmol, a waste collection and recycling platform. The website lives in [nirmol-client](https://github.com/TanimSec/nirmol-client).

**Status:** the API is complete and tested. The website pages that use it are in progress.

## Built with

Express 5, TypeScript, MongoDB with Mongoose, Better Auth, jose, Zod, SSLCommerz, Cloudinary and Gemini. Tests use Vitest and Supertest.

## Run it

Needs Node 22 or newer and a MongoDB replica set, such as a free Atlas cluster.

```bash
npm install
cp .env.example .env   # then fill in the values
npm run seed:admin     # creates the first admin from ADMIN_EMAIL and ADMIN_PASSWORD
npm run seed:demo      # optional: sample logins and six months of data, needs DEMO_PASSWORD
npm run dev
```

The server refuses to start if a variable is missing. The first test run downloads a MongoDB binary of about 840 MB.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on port 5000 |
| `npm test` | Tests on an in-memory database |
| `npm run typecheck` | Type check |
| `npm run lint` | Lint |

`seed:demo` refuses to run on a database that already has collection requests. Its payments have a `SEED-` transaction ID.

## Endpoints

All paths start with `/api`. Private paths need `Authorization: Bearer <token>`.

| Method | Path | What it does |
| --- | --- | --- |
| **Anyone** | | |
| GET | `/health` | Server and database state |
| GET | `/categories`, `/categories/:id`, `/areas` | Active categories and service areas |
| GET | `/impact` | Public totals |
| POST | `/ai/chat` | Recycling assistant |
| **Any signed-in user** | | |
| GET, PATCH | `/me` | Profile |
| POST | `/uploads/:purpose` | Image for `category`, `waste`, `proof` or `profile`, 3 MB at most |
| GET | `/notifications` | Notifications and unread count |
| PATCH | `/notifications/:id/read`, `/notifications/read-all` | Mark as read |
| **Customer** | | |
| GET | `/customer/stats` | Dashboard totals |
| GET, POST | `/customer/requests` | List and create requests |
| GET | `/customer/requests/:id` | One request |
| PATCH | `/customer/requests/:id/cancel` | Cancel before collection |
| POST | `/customer/requests/:id/pay` | Open the payment page |
| GET | `/customer/payments`, `/customer/payments/:id` | Payment history |
| POST | `/customer/payments/:id/check` | Ask the gateway again |
| **Operator** | | |
| GET | `/operator/stats`, `/operator/centers` | Dashboard totals, active recycling centers |
| GET | `/operator/requests`, `/operator/requests/:id` | Assigned requests |
| PATCH | `/operator/requests/:id/schedule`, `/collect`, `/confirm-fee`, `/complete` | Move a request forward |
| PATCH | `/operator/requests/:id/items/:itemId/recycling` | Record recyclable and non-recyclable weight |
| **Admin** | | |
| GET | `/admin/stats`, `/admin/analytics` | Dashboard totals and charts |
| GET, POST | `/admin/categories`, `/admin/areas`, `/admin/centers`, `/admin/operators` | List and create |
| GET, PATCH, DELETE | the same paths with `/:id` | Read, edit, delete if unused |
| GET | `/admin/requests`, `/admin/requests/:id`, `/admin/requests/:id/payments` | All requests and their payments |
| PATCH | `/admin/requests/:id/approve`, `/reassign`, `/reject`, `/cancel` | Decide on a request |
| PATCH | `/admin/payments/:id/reject` | Refuse a payment held as risky |
| **SSLCommerz** | | |
| POST | `/payments/sslcommerz/success`, `/fail`, `/cancel`, `/ipn` | Gateway callbacks |

Lists accept `page`, `limit`, `sort` and `q`. Request lists also accept `status`, `paymentStatus`, `area`, `category`, `operator`, `from` and `to`.

Responses look like `{ "success": true, "message": "...", "data": ... }`. Lists add `meta` with the page and total.
