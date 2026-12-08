# Hyperlocal Marketplace — Backend

REST API for a hyperlocal grocery marketplace. Vendors keep their own
catalogue, customers discover nearby shops and order from one, and an admin
approves or disables vendors.

**Node.js · TypeScript · Express 5 · PostgreSQL · Prisma 7 · Zod · JWT**

| | |
|---|---|
| API | https://assigmentecombackend-6j0jblkb.b4a.run |
| API docs | https://assigmentecombackend-6j0jblkb.b4a.run/docs |
| OpenAPI spec | https://assigmentecombackend-6j0jblkb.b4a.run/openapi.yaml |

---

## Setup

Needs Node 20+ and Docker (or any local PostgreSQL 14+).

```bash
npm install                   # also generates the Prisma client
docker compose up -d          # postgres:17 on :5432
cp .env.example .env          # defaults match docker-compose
npm run db:deploy             # apply migrations
npm run db:seed               # demo data
npm run dev                   # http://localhost:4000
```

Check it:

```bash
curl http://localhost:4000/health
curl "http://localhost:4000/api/shops/nearby?lat=12.9716&lng=77.5946&radiusKm=10"
```

### Environment

| Variable | Required | Default | |
|---|---|---|---|
| `DATABASE_URL` | yes | — | PostgreSQL connection string |
| `JWT_SECRET` | yes | — | min 32 chars |
| `PORT` | no | `4000` | |
| `NODE_ENV` | no | `development` | |
| `JWT_EXPIRES_IN` | no | `7d` | |
| `CORS_ORIGIN` | no | any origin | Comma-separated allowlist; set in production |

Validated with Zod at boot, so a missing or bad value stops the process
immediately with a readable message instead of failing later.

### Scripts

| | |
|---|---|
| `npm run dev` | dev server with reload |
| `npm run build` / `start` | compile to `dist/`, run it |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:deploy` | apply migrations |
| `npm run db:migrate` | create a migration from schema changes |
| `npm run db:seed` | demo data (idempotent) |
| `npm run db:studio` | Prisma Studio |
| `npm run docs:lint` | validate `openapi.yaml` |

### Demo accounts

Seeded by `npm run db:seed`. Password for all: `password123`

| Email | Role | |
|---|---|---|
| `admin@hyperlocal.test` | admin | |
| `ravi@hyperlocal.test` | vendor, approved | Ravi Kirana Store, MG Road |
| `meena@hyperlocal.test` | vendor, approved | Meena Fresh Mart, Indiranagar |
| `arjun@hyperlocal.test` | vendor, **pending** | hidden until approved |
| `asha@hyperlocal.test` | customer | |
| `dev@hyperlocal.test` | customer | |

Arjun is pending on purpose — approve him via the admin API and his shop
appears in customer search, which demonstrates the whole approval flow in two
calls.

---

## API

Browse it at **`/docs`**, or import **`/openapi.yaml`** into Postman or
Insomnia. 23 endpoints under `/api`, grouped as auth, customer discovery, cart,
orders, vendor and admin.

Authenticate with `Authorization: Bearer <token>` from `POST /api/auth/login`.

Errors are one shape everywhere; clients switch on the status code:

```jsonc
{ "message": "You can only manage your own products" }

// 400 adds per-field detail
{ "message": "Validation failed", "errors": { "email": ["Invalid email address"] } }
```

`400` validation · `401` no/invalid token · `403` wrong role or inactive
account · `404` not found *or not yours* · `409` conflict · `413` body too
large · `500` unexpected.

A `500` never leaks the underlying error — it is logged server-side and the
client is told only `"Something went wrong"`.

---

## Design decisions

**Layout.** `modules/<name>/` each hold `schema · service · controller ·
routes`. Controllers parse the request and send the response; **services hold
all logic**, throw `AppError`, and never touch `res`. Routes are mounted in one
place (`src/routes.ts`).

**One `users` table with a `role` enum**, not three tables. Auth is identical
for all three portals, so one login endpoint and one `status` column cover
registration, approval and disabling.

**Money is `Int` in minor units** (paise). Never a float.

**`order_items` copies in `title` and `priceCents` at checkout.** An order must
not change when a vendor later renames or reprices a product. Products are soft
deleted, and `order_items.productId` is `ON DELETE RESTRICT`, so the database
itself refuses to let a deletion destroy order history. `cart_items.productId`
is `CASCADE` — a live cart may lose an item, history may not.

**`shops.vendorId` and `carts.customerId` are `UNIQUE`**, so "one shop per
vendor" and "one cart per customer" are constraints rather than conventions.

**`authenticate` re-reads the user on every request** instead of trusting the
token payload. It costs one primary-key lookup, and it is what makes "admin
disables a vendor" take effect immediately rather than whenever a 7-day token
expires. It also means the `role` claim in a token is never trusted.

**Ownership is part of the query, not a check after it.** Where there is no id
in the route the query is keyed on the caller (`where: { vendorId }`); where
there is, ownership joins the predicate:

```ts
prisma.product.findFirst({ where: { id, deletedAt: null, shop: { vendorId } } })
```

A resource that exists but belongs to someone else returns **404, not 403** — a
403 would confirm the id is real.

**`POST /orders` takes no request body.** Items, prices and the total are read
from the database, so there is nothing for a client to tamper with. One
transaction: check the vendor is approved and the shop open, re-read
availability, compute the total, create the order with price snapshots, delete
the cart. Either the order exists and the cart is gone, or neither.

**Nearby search** uses a bounding box (served by `@@index([latitude,
longitude])`) to narrow candidates, then haversine for exact distance and
order. Only shops of `APPROVED` vendors are ever visible. PostGIS would be the
production answer; this keeps the stack to plain PostgreSQL.

---

## Assumptions

1. **One shop per vendor** — enforced by a unique constraint.
2. **Adding from a second shop returns `409`** rather than silently replacing
   the cart. `DELETE /cart` is the explicit way to start over; a cart
   represents real effort and should not vanish unasked.
3. **Emptying a cart deletes it**, releasing the shop lock — otherwise a
   customer who removes every item stays tied to a shop with nothing in it.
4. **Browsing is public.** `/shops/nearby` and `/shops/:id` need no token;
   a catalogue holds no user-specific data. The cart and orders do.
5. **Customers and admins are `APPROVED` on creation; vendors are `PENDING`.**
   `ADMIN` is not an accepted registration role — admins are seeded.
6. **Orders have no lifecycle beyond `PLACED`.** No payment or fulfilment was
   in scope, so `CANCELLED` exists in the enum but no endpoint sets it.
7. **Quantities are capped at 99** per product.
8. **Prices are supplied as integers** in minor units.

## Known limitations

- **No automated tests.** Every endpoint was verified manually against a live
  database, which is not the same thing.
- Vendors cannot view orders placed with them — not in the brief's vendor list.
- The bounding box does not wrap across the antimeridian, and `radiusKm` is
  capped at 50.
- No refresh tokens or revocation list; a stolen token is valid until it
  expires. Disabling the account does cut access immediately.
- No rate limiting on `/auth/login`.
- Admin order listing uses `limit`/`offset`; cursor paging would scale better.
- Product images are vendor-supplied URLs — there is no upload pipeline.

---

## Deployment

Running as **Neon** (database) + **Back4App Containers** (API) + **Vercel**
(frontend). Any Node host works; the app is a plain Express server.

1. **Neon** — create a project, copy the connection string (keep
   `?sslmode=require`).
2. **Migrate and seed** from your machine, once:
   ```bash
   DATABASE_URL="<neon-string>" npm run db:deploy
   DATABASE_URL="<neon-string>" npm run db:seed
   ```
3. **Host** — build `npm install && npm run build`, start `npm start`, health
   check `/health`. Set `NODE_ENV`, `DATABASE_URL`, `JWT_SECRET`. Do not set
   `PORT`; the platform provides it.
4. **After the frontend is live**, set `CORS_ORIGIN` to its URL and redeploy.

A committed `.npmrc` sets `include=dev`. Without it a host that sets
`NODE_ENV=production` skips `devDependencies` — where TypeScript and the
`@types/*` packages live — and the build fails with `Could not find a
declaration file for module 'express'`.

Free tiers sleep when idle, so the first request after a quiet spell can be
slow. The frontend pings `/health` on load so the API wakes while the page is
being read.
