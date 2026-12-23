# Nirmol API

Express API for [Nirmol](https://nirmol-client.vercel.app), a waste collection and recycling platform for homes and businesses in Dhaka. It enforces every rule: who may do what, when a request may move on, how a fee is calculated and when a payment counts as paid.

The website and dashboards are in [nirmol-client](https://github.com/TanimSec/nirmol-client).

| | |
| --- | --- |
| Live API | https://nirmol-server.vercel.app |
| Health check | https://nirmol-server.vercel.app/api/health |
| Live site | https://nirmol-client.vercel.app |
| Tests | 135, on an in-memory database |

**Contents:** [Features](#features) · [Architecture](#architecture) · [Request workflow](#request-workflow) · [Payments](#payments) · [Data model](#data-model) · [Security](#security) · [Endpoints](#endpoints) · [Run it locally](#run-it-locally) · [Tests](#tests) · [Project structure](#project-structure)

## Features

- **Three roles** (Customer, Operator, Admin), checked on every request
- **Full collection workflow** with ten allowed actions, defined in one table
- **Exact fees**, calculated in whole poisha from the prices saved on the request
- **SSLCommerz payments** that are marked as paid only after the gateway confirms them
- **Recycling records** for each category, where recyclable and non-recyclable weight must equal the collected weight
- **Management** of categories, prices, service areas, recycling centers and operators, with protection against deleting anything in use
- **Statistics** from MongoDB aggregation: monthly requests, collection and revenue, waste by category, area totals and recycling center performance
- **Notifications** for each step that concerns a person
- **Image uploads** to Cloudinary, checked by content and stripped of camera data
- **AI assistant** with Gemini, given the current categories, prices and areas for each question
- **Search, filters, sorting and paging** for lists

## Architecture

```mermaid
flowchart LR
  Browser["Browser"] -->|Bearer token| API
  Next["nirmol-client<br/>Next.js, Better Auth"] -->|public keys| API

  subgraph API["Express 5"]
    direction TB
    M["Middleware<br/>helmet, CORS, limits,<br/>login, role"] --> R["Routes<br/>Zod validation"]
    R --> S["Services<br/>business rules"]
    S --> D["Mongoose models"]
  end

  D --> DB[("MongoDB Atlas")]
  S --> Cloudinary
  S --> Gemini
  S <--> SSLCommerz
```

The path of a private request:

1. **Token:** the signature is verified with the client's public keys, along with issuer, audience and expiry.
2. **Account:** the user is read from the database again. The role in the token is never trusted, and a deactivated account stops working at once.
3. **Role:** each group of routes accepts one role. A wrong role gets `403`.
4. **Input:** Zod refuses unknown fields. A body that tries to send a price or a fee is rejected.
5. **Ownership:** it is part of the database query, so another person's record answers `404`, as if it did not exist.

## Request workflow

```mermaid
stateDiagram-v2
  [*] --> REQUESTED: customer creates
  REQUESTED --> APPROVED: admin approves, assigns operator
  APPROVED --> SCHEDULED: operator sets date and slot
  SCHEDULED --> COLLECTED: operator records weights
  COLLECTED --> AWAITING_PAYMENT: operator confirms fee
  AWAITING_PAYMENT --> PAID: gateway confirms payment
  PAID --> COMPLETED: every category processed
  COMPLETED --> [*]
```

| Action | Who | Allowed while the request is |
| --- | --- | --- |
| Reject, with a reason | Admin | `REQUESTED`, `APPROVED`, `SCHEDULED` |
| Cancel | Its customer, or an admin | `REQUESTED`, `APPROVED`, `SCHEDULED` |
| Reassign to another operator | Admin | `APPROVED`, `SCHEDULED` |
| Change the schedule | Assigned operator | `SCHEDULED` |
| Record recycling | Assigned operator | `PAID` |

- All of this lives in one table in [`transition.ts`](src/modules/requests/transition.ts). Anything else gets `409`.
- Each change is a single conditional update. If the status or the operator changed in the meantime, nothing is written.
- Each step is added to `statusHistory`, which the website shows as a timeline.
- Names, prices and addresses are copied into the request, so later edits never change old records.

**Fee:** `sum of (actual kg × saved price per kg)`. It is calculated in whole numbers, which avoids errors such as `0.1 + 0.2`. The online fee must be between ৳10 and ৳500,000.

## Payments

```mermaid
sequenceDiagram
  participant C as Customer
  participant A as Nirmol API
  participant S as SSLCommerz
  C->>A: Pay (no amount sent)
  A->>A: Save a PENDING payment for the stored fee
  A->>S: Open a payment session
  S-->>C: Payment page
  C->>S: Pays
  par Browser returns
    S->>A: success, through the browser
  and Server notice
    S->>A: ipn, server to server
  end
  A->>S: Ask the validation API
  S-->>A: Status, transaction, amount, currency
  A->>A: Everything matches: mark payment and request PAID together
  A-->>C: Result page
```

- **Callbacks are not believed.** They only say which payment to ask about. The success page, the server notice and "Check status" all use the same function, in any order and any number of times.
- **It works with the browser closed**, because SSLCommerz also notifies the server directly.
- **A second payment cannot count.** Unique database indexes allow one open and one paid payment for each request. If a customer still pays twice, admins are told to refund the extra one.
- **Risky payments are held** for an admin to review.
- **A forged "failed" callback does nothing** to a paid order, because the gateway is asked first.

The live demo uses the SSLCommerz sandbox, so no real money moves.

## Data model

```mermaid
erDiagram
  USER ||--o{ REQUEST : "creates or collects"
  USER ||--o{ NOTIFICATION : receives
  AREA ||--o{ REQUEST : "is pickup area of"
  REQUEST ||--|{ ITEM : contains
  CATEGORY ||--o{ ITEM : "is copied into"
  CENTER |o--o{ ITEM : recycles
  REQUEST ||--o{ PAYMENT : "is paid by"

  USER {
    string role "CUSTOMER, OPERATOR, ADMIN"
    string status "ACTIVE, INACTIVE"
  }
  REQUEST {
    string requestNumber "NRM-2026-000123"
    string status
    string paymentStatus
    number estimatedFee
    number finalFee
    array statusHistory
  }
  ITEM {
    number unitPrice "saved at booking"
    number estimatedKg
    number actualKg
    object recycling
  }
  PAYMENT {
    string tranId
    number amount
    string status "PENDING, PAID, FAILED"
    boolean onHold
  }
```

Items are stored inside their request. Better Auth owns the `user`, `session`, `account` and `jwks` collections.

## Notifications

| Event | Who is told |
| --- | --- |
| New request | Admins |
| Approved, reassigned | Customer and the operators concerned |
| Rejected | Customer and operator |
| Scheduled, collected, payment due | Customer |
| Cancelled | The other side, and the operator |
| Payment completed | Customer, operator, admins |
| Payment on hold, refund needed | Admins |
| Recycling completed | Customer, admins |

## Security

- No secrets in the code and no fallback values. The server refuses to start if a variable is missing.
- No public request can create an operator or an admin. Admins create operators, who must change their temporary password first. The first admin comes from a script.
- Deactivating an operator ends all of their sessions.
- Uploads: 3 MB at most, JPG, PNG or WebP only, recognised by the first bytes and not by the file name. Each purpose is limited to the roles that need it.
- Rate limits for the API, uploads and the assistant, `helmet` headers and one allowed browser origin.
- The assistant cannot see accounts, requests or payments, and says so. Conversations are not stored.

## Endpoints

All paths start with `/api`. Private paths need `Authorization: Bearer <token>`.

### Anyone

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/health` | Server and database state |
| GET | `/categories`, `/categories/:id` | Active waste categories |
| GET | `/areas` | Active service areas |
| GET | `/impact` | Public totals |
| POST | `/ai/chat` | Recycling assistant |

### Any signed-in user

| Method | Path | What it does |
| --- | --- | --- |
| GET, PATCH | `/me` | Profile |
| POST | `/uploads/:purpose` | Image for `category`, `waste`, `proof` or `profile` |
| GET | `/notifications` | Notifications and unread count |
| PATCH | `/notifications/:id/read`, `/notifications/read-all` | Mark as read |

### Customer

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/customer/stats` | Dashboard totals |
| GET, POST | `/customer/requests` | List and create requests |
| GET | `/customer/requests/:id` | One request |
| PATCH | `/customer/requests/:id/cancel` | Cancel before collection |
| POST | `/customer/requests/:id/pay` | Open the payment page |
| GET | `/customer/payments`, `/customer/payments/:id` | Payment history |
| POST | `/customer/payments/:id/check` | Ask the gateway again |

### Operator

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/operator/stats` | Dashboard totals |
| GET | `/operator/centers` | Active recycling centers |
| GET | `/operator/requests`, `/operator/requests/:id` | Assigned requests |
| PATCH | `/operator/requests/:id/schedule` | Set the date and slot |
| PATCH | `/operator/requests/:id/collect` | Record the weights |
| PATCH | `/operator/requests/:id/confirm-fee` | Open the request for payment |
| PATCH | `/operator/requests/:id/items/:itemId/recycling` | Record recyclable and non-recyclable weight |
| PATCH | `/operator/requests/:id/complete` | Finish the request |

### Admin

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/admin/stats`, `/admin/analytics` | Totals and chart data |
| GET, POST | `/admin/categories`, `/admin/areas`, `/admin/centers`, `/admin/operators` | List and create |
| GET, PATCH, DELETE | The same paths with `/:id` | Read, edit, delete if unused |
| GET | `/admin/requests`, `/admin/requests/:id` | All requests |
| GET | `/admin/requests/:id/payments` | Payments of one request |
| PATCH | `/admin/requests/:id/approve`, `/reassign`, `/reject`, `/cancel` | Decide on a request |
| PATCH | `/admin/payments/:id/reject` | Refuse a payment on hold |

### SSLCommerz

| Method | Path | What it does |
| --- | --- | --- |
| POST | `/payments/sslcommerz/success`, `/fail`, `/cancel` | The customer's browser returns |
| POST | `/payments/sslcommerz/ipn` | Notice from the gateway's server |

### Lists and answers

Paged lists accept `page`, `limit` and `sort`. Lists with a search box also accept `q`. Request lists add `status`, `paymentStatus`, `area`, `category`, `operator`, `from` and `to`.

```json
{
  "success": true,
  "message": "...",
  "data": {}
}
```

Paged lists add `meta` with the page and total. Errors have `success: false` and a message, and `details` by field for forms.

| Code | Meaning |
| --- | --- |
| `400` | Invalid input |
| `401` | Not logged in, or the token expired |
| `403` | Wrong role, or a deactivated account |
| `404` | Missing, or belongs to someone else |
| `409` | Not possible in the current state |
| `429` | Too many requests |
| `502`, `503` | An outside service did not answer |

## Built with

Express 5, TypeScript, MongoDB with Mongoose 9, Better Auth, jose, Zod, Multer, Cloudinary, Google Gemini and SSLCommerz. Tests use Vitest and Supertest. Hosted on Vercel.

## Run it locally

You need Node 22 or newer, a MongoDB replica set such as a free Atlas cluster, and [nirmol-client](https://github.com/TanimSec/nirmol-client) running on port 3000, because login happens there.

```bash
git clone https://github.com/TanimSec/nirmol-server.git
cd nirmol-server
npm install
cp .env.example .env   # then fill in the values
npm run seed:admin     # creates the first admin
npm run seed:demo      # optional: demo logins and six months of data
npm run dev
```

| Variable | What it is |
| --- | --- |
| `PORT` | Local port, 5000 in the example |
| `MONGODB_URI`, `DB_NAME` | Database. Same values as the client |
| `BETTER_AUTH_SECRET` | Random text of at least 32 characters. Same value as the client |
| `CLIENT_URL`, `SERVER_URL` | Addresses of both apps, without a slash at the end |
| `JWT_AUDIENCE` | Same value as the client |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Image storage |
| `SSLCZ_STORE_ID`, `SSLCZ_STORE_PASSWORD`, `SSLCZ_IS_LIVE` | Payment gateway. `false` uses the sandbox |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | AI assistant |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Used only by `seed:admin` |
| `DEMO_PASSWORD` | Used only by `seed:demo`, for the demo logins |

Never commit `.env`. Git already ignores it. For server notices, set the IPN address in the SSLCommerz panel to `<SERVER_URL>/api/payments/sslcommerz/ipn`.

`seed:demo` refuses to run on a database that already has requests. Its payments carry a `SEED-` transaction ID, so they are never mistaken for gateway payments.

## Tests

| Command | What it does |
| --- | --- |
| `npm test` | All tests. The first run downloads a MongoDB binary of about 840 MB |
| `npm run typecheck` | Type check |
| `npm run lint` | Lint |

The tests cover login and roles, ownership, status rules, fees with decimals, forged and repeated payment callbacks, double payments, recycling sums, deletion rules, uploads, the assistant and each statistic against totals calculated by hand. SSLCommerz, Cloudinary and Gemini are replaced by stand-ins, so tests need no real keys.

## Project structure

```
src/
  app.ts            routes and middleware in order
  config/           environment, database, roles
  middleware/       login, roles, limits, errors
  lib/              money, dates, lists, shared field rules
  modules/
    assistant/      Gemini chat
    catalog/        categories, areas, recycling centers
    notifications/
    operators/      operator accounts
    payments/       SSLCommerz, settling, history
    requests/       workflow and status table
    stats/          aggregation pipelines
    uploads/        image checks and Cloudinary
    users/          profile and staff accounts
scripts/            first admin and demo data
tests/              tests and stand-ins for outside services
```
