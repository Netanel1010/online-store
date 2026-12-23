# Online Store API

The backend of the online store: **Node.js**, **Express 5** and **TypeScript**. It has health
checks, JSON parsing, CORS, validated configuration, central error handling, a **MongoDB**
connection (the official driver) with a managed life cycle, a read-only **Products API** that serves
the catalog from MongoDB (with the search, filtering, sorting and paging of the product listings done
in MongoDB), **authentication**, a **cart** per account and **orders**.

The storefront loads its products from this API, in production (hosted on Render, with MongoDB
Atlas) and in development. Accounts and sessions are in the API ([Authentication](#authentication)),
and so are the carts of the signed-in visitors ([Cart](#cart)) and the orders they place
([Orders](#orders)). Only the favorites still live in the frontend. How the API is deployed and
checked is in [`docs/deployment.md`](../docs/deployment.md).

It is an npm workspace of this repository, so one `npm install` at the root installs everything and
the root ESLint, Prettier and TypeScript settings apply to it.

This page describes how the API behaves and why. The contract itself (every endpoint, parameter, body,
answer and error code) is the OpenAPI document [`docs/openapi.yaml`](../docs/openapi.yaml), and how the
API fits with the site and the database is in the [architecture overview](../docs/architecture.md).

## Run it locally

Requires **Node.js 22.9 or newer** (the repository CI uses 24).

```bash
npm install                 # once, at the repository root
npm run dev:server          # API on http://localhost:3001, restarts on changes
```

```bash
curl http://localhost:3001/api/health
# {"status":"ok","uptime":12,"timestamp":"2026-01-01T12:00:00.000Z"}
```

Run the storefront next to it with `npm run dev`. Its origin (`http://localhost:5173`) is already
allowed by CORS, and in development the storefront calls `http://localhost:3001` by default. The
storefront needs the products in MongoDB, so set `MONGODB_URI` and
[seed the products](#seed-the-products) first.

Node prints `.env not found. Continuing without it.` when there is no `.env` file. That is fine:
every setting has a development default. Without `MONGODB_URI` the API starts without a database
(see below).

## MongoDB

The database is optional in development and test, and **required in production**.

- **No `MONGODB_URI`:** the API logs `MONGODB_URI is not set: running without a database` and
  starts. Working on the storefront or on routes that need no data takes no MongoDB.
- **`MONGODB_URI` set:** the API connects **before it starts listening**. If the database cannot be
  reached within `MONGODB_CONNECT_TIMEOUT_MS`, it stops with exit code 1 and the reason, instead of
  accepting requests it cannot answer. Credentials are never printed.

The same code and the same variables are used for a local MongoDB and for Atlas; only the
connection string differs. Put it in `server/.env` (git-ignored), never in a committed file.

### Local MongoDB

Install MongoDB Community Server (or start any MongoDB instance) and keep it on its default port:

```ini
# server/.env
MONGODB_URI=mongodb://localhost:27017
MONGODB_DB_NAME=online-store-dev
```

### MongoDB Atlas

1. Create a cluster (the free tier is enough) and a database user.
2. Under Network Access, allow your IP address.
3. Copy the connection string for drivers (`mongodb+srv://...`) into `server/.env`:

```ini
# server/.env
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/
MONGODB_DB_NAME=online-store-dev
```

Special characters in the password must be URL-encoded (`@` is `%40`, `:` is `%3A`, `/` is `%2F`):
a raw `@` makes the driver refuse the string with `Invalid connection string`. `MONGODB_DB_NAME`
decides which database is used; a database name in the connection string is ignored.

### Check the connection

```bash
curl http://localhost:3001/api/health/ready
# {"status":"ok","database":"up"}
```

| Endpoint                | Question                | Answer                                                                                                         |
| ----------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`       | Is the process up?      | Always `200`. Never touches the database, so a database outage cannot make a host restart a healthy server.    |
| `GET /api/health/ready` | Can it do its work?     | `200` with `database` `up` or `not_configured`, or `503` with `database: "down"`. No details about the cause.  |

## Products API

A read-only API over the products stored in MongoDB. It never reads `products.json`: that file is
only the source of the [seed](#seed-the-products). Without a configured database both endpoints
answer `503 database_not_configured`.

| Endpoint                            | Returns                                                         |
| ----------------------------------- | --------------------------------------------------------------- |
| `GET /api/products`                 | One page of the products that match the query, with the numbers to build a pager (and, on request, the filter options) |
| `GET /api/products/:id`             | One product, by its id (the manufacturer SKU, e.g. `CC-9011240-WW`) |
| `GET /api/categories`               | How many products each category has: `{ "items": [{ "id": "cpu", "count": 5 }] }`, only categories that have some |

```json
{
  "items": [{ "id": "100-000000593", "category": "cpu", "brand": "amd", "name": "...", "...": "..." }],
  "page": 1,
  "limit": 20,
  "total": 31,
  "totalPages": 2
}
```

- **Paging:** `page` is 1 or more (default 1) and `limit` is 1 to 100 (default 20), both plain
  digits. Anything else is `400 invalid_pagination`. A page past the end is `200` with an empty
  `items` and the real `total`. Products are ordered by `id`, so paging is stable. Unknown query
  parameters are ignored.
- **A lookup by id:** `?ids=A-1,B-2` (or the parameter repeated) returns only those products, in one page: at most 100 ids, each a valid product id. An id with no product is left out of the answer, and an empty list is `400 invalid_query` (it must never be read as "every product"). It combines with every other parameter, and it is how the storefront reads the products of the cart, the favorites, the checkout and an order.
- **The sale and the recommended products:** `?sale=true` lists only the products that have an original price, `?recommended=true` only the recommended ones (`false`, or leaving them out, means no restriction). They are what the home page shows, and combine with every other parameter and with the filter options.
- **One product:** `:id` may contain letters, digits, `.`, `_` and `-`, up to 64 characters.
  Anything else is `400 invalid_product_id`, and an id that does not exist is
  `404 product_not_found`.
- **The product** has exactly the fields of the storefront's Zod schema
  (`src/features/products/schema.ts`), which is used to validate the seed and every stored document
  that is read. That schema trims text, so a value with a leading space in `products.json` is served
  trimmed. MongoDB's own `_id` is never part of a response.
- **Errors** use the usual `{ "error": { "code", "message" } }` shape. A database failure is a
  generic `500 internal_error`: the details stay in the server log.
- **Caching.** A successful read carries `Cache-Control: public, max-age=60,
  stale-while-revalidate=3600`: for a minute a browser answers a repeated read itself, and for an
  hour after that it shows what it has at once and asks again in the background. A returning
  visitor therefore does not wait for a sleeping host, and a change to the catalog can take up to
  that long to show for someone who already has the old one. An error is never cached. CORS
  preflight answers are cached for ten minutes (`Access-Control-Max-Age`).
- **The storefront uses this API.** The products, category and search pages send the search text,
  the filters and the sort and read the matching products (following the pages until the last) and
  the filter options; a product page reads `GET /api/products/:id`. Nothing reads the whole catalog:
  the cart, the favorites, the checkout and the orders use the lookup by id, the home page the sale and
  recommended lists, the category links `GET /api/categories`, and the search suggestions the first five
  products of `?q=` (the search of the results page itself). A `400` or `404` for a product means
  "no such product" to the storefront; any other failure is an error.

### Search, filters and sorting

All parameters are optional and combine: a product has to pass every one of them. A parameter that
is not valid is `400 invalid_query`, in the usual error shape, with a message that names the
parameter and does not repeat what was sent. The paging errors keep their own code,
`invalid_pagination`.

| Parameter       | Meaning                                                                                                                                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `q`             | Search text, up to 100 characters (after trimming). Empty or blank means no search. May not be repeated.                                                                                                                                       |
| `category`      | One of the storefront's category ids (`cpu`, `gpu`, ...).                                                                                                                                                                                      |
| `brand`         | A brand id (`amd`, `intel`, ...), repeated for several: a product has one brand, so they are OR-ed.                                                                                                                                            |
| `s.<label>`     | A specification filter: the label (for example `s.תושבת מעבד`, URL-encoded) with the selected value, repeated per value. Values of one label are OR-ed, different labels are AND-ed. Labels and values are up to 100 characters, 60 values in all. |
| `sort`          | `default` (by `id`, or the best match first when there is a search), `price-asc`, `price-desc`, `name-asc` or `name-desc`.                                                                                                                      |
| `facets`        | `true` adds `facets`, the filter options with their counts (see below). `false` is the default.                                                                                                                                                |
| `page`, `limit` | As above.                                                                                                                                                                                                                                      |

These are the filters the storefront has always had (there is no price range, for example), and
the same words, brands and specifications give the same products as before, in the same order.

- **Search.** The text is normalized (lower case, no accents or niqqud, punctuation is only a
  separator) and split into at most 8 words; every word has to match. A word of one or two
  characters matches the start of a word, a longer one any part of a word ("4070" finds
  "N4070GAMING"), and a single word of four or more characters also matches across a space
  ("rtx4070" finds "RTX 4070"). It looks at the name, SKU, brand and category first, and only when
  nothing in the category matches there at all, at the specification values and feature lines too.
  The rules are the storefront's own (`src/features/products/listing/search.ts`), which the API
  shares. MongoDB cannot normalize Hebrew text while it searches, so each product is stored with the
  normalized text of those fields in a `search` object (never returned), and a search is one
  pattern per word on it. The typed text is reduced to letters and digits and escaped, so it cannot
  become a pattern of its own, and the number of words is capped.
- **Ranking.** Without a `sort`, a search lists the best match first (a whole word in the name beats
  a part of a word in the specifications, and so on). That needs every match, so the API reads the
  matches (only those) and pages them itself. With a `sort`, MongoDB sorts and pages.
- **Sorting.** MongoDB sorts with a Hebrew collation in which numbers compare as numbers ("GTX 970"
  before "GTX 1070"); a price sort breaks ties by name, and every sort ends with the `id`, so pages
  never overlap. The values of specification filters are compared as exact text, not with that
  collation, which would take `08GB` for `8GB`.
- **Specification filters** exist within a category, and only for the options that are offered
  there (see below). A selection that is not (an unknown label or value, a label that is not worth a
  filter, or no `category` at all) is ignored instead of returning no products.
- **`total` and `totalPages`** count the products that match, not the whole catalog. Nothing
  matching is `200` with `items: []` and `total: 0`.
- **No new indexes.** The queries filter on small, bounded values of a catalog this size and search
  with unanchored patterns, which no index can serve; the unique index on `id` keeps serving the
  default order and `GET /api/products/:id`.

#### Filter options (`facets=true`)

The filter panel of the storefront, computed by the API with grouped queries so that the counts
agree with the results:

```json
{
  "facets": {
    "brands": [
      { "value": "amd", "count": 3 },
      { "value": "intel", "count": 8 }
    ],
    "specs": [{ "label": "תושבת מעבד", "options": [{ "value": "AM5", "count": 3 }] }]
  }
}
```

- The options that exist depend on the category and the search text, not on what is ticked: the
  brands of those products (none when there is no choice, unless a brand is ticked) and, within a
  category, the specification labels that are worth a filter (see `SPEC_FACET_RULES` in
  `facets.ts`: a label shared by everyone, or with a different value on almost every product, is
  left out). Groups and options are in alphabetical order.
- A `count` answers "how many products would I get if I ticked this?": the other groups' selections
  apply, the option's own group does not, so an option with `0` can be shown as unavailable.

Three layers, each with one job: `routes.ts` reads the request (`listQuery.ts` validates the query
string) and sends the answer, `service.ts` holds the rules (paging, where a search looks, which
specification filters apply, ranking, the filter options) and what a missing product means, and
`repository.ts` is the only code that knows MongoDB (the `products` collection and its queries,
built in `productFilter.ts` and `searchFields.ts`, and its index).

## Authentication

Accounts and sessions live in MongoDB (`users` and `sessions`) and are served by the API under
`/api/auth`. There is one kind of account: a signed-in visitor is the only thing the API tells
apart. Every route of the cart and of the orders puts `createRequireAuth` in front of it (see
[Protecting a route](#protecting-a-route)).
No roles exist, because nothing in the store needs them yet.

| Endpoint                   | Needs a token | What it does                                                                                                   |
| -------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/register`  | no            | Creates the account and signs it in. `201` with `{ user, token, expiresAt }`.                                  |
| `POST /api/auth/login`     | no            | Checks the credentials. `200` with `{ user, token, expiresAt }`.                                               |
| `GET /api/auth/me`         | yes           | `200` with `{ user }`: who the token belongs to.                                                               |
| `POST /api/auth/logout`    | no (uses it)  | Ends the session of the token it is sent. Always `204`, also for a token that is not a session (nothing is revealed). |
| `POST /api/auth/logout-all` | yes          | Ends **every** session of the account, on every device, the one that asks included. `204`. A token that is not a live session gets `401`, so it cannot be used to end the others. |

```bash
curl -X POST http://localhost:3001/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Dana","email":"dana@example.com","password":"<a password of 8 or more characters that is not a common one>"}'
# {"user":{"id":"…","name":"Dana","email":"dana@example.com"},"token":"<43 characters>","expiresAt":"…"}

curl http://localhost:3001/api/auth/me -H 'Authorization: Bearer <token>'
# {"user":{"id":"…","name":"Dana","email":"dana@example.com"}}
```

**Why bearer tokens and not cookies.** The site (`github.io`) and the API (`onrender.com`) are
different _sites_, so a session cookie would be a third-party cookie, which Safari and a growing
number of browser settings block: sign-in would silently fail for those visitors. A token that the
page sends in `Authorization: Bearer <token>` works the same everywhere, needs no CSRF protection (a
request from another site cannot add the header), and needs no `credentials` in CORS. The price is
that the token is kept in the page's `localStorage`, where a script that ran in the page (an XSS
bug) could read it; the answer to that is the short life of a session, its revocation on sign-out,
and a storefront that renders all text as text, never as HTML.

**Sessions.** A token is 256 random bits (no JWT, nothing to sign, so **no secret to configure**).
The API stores only its SHA-256 digest, with the account, and the moment it ends: 7 days after the
sign-in. A token is valid only while that session exists, so signing out really ends it, on the
server, and a copy of the database cannot be used to sign in. MongoDB removes expired sessions by
itself (a TTL index, about once a minute); the API checks the end date too, because that removal is
not instant. Every sign-in is a session of its own: two browsers do not affect each other.

**Limits on sessions.** An account keeps at most **10** sessions (`MAX_SESSIONS_PER_USER` in
`auth/service.ts`): signing in once more ends the oldest one, by the time of its sign-in, so a stolen
or forgotten token cannot pile up and the collection does not grow without end for one account. The
newest session is never the one that is ended, and neither are another account's. Ending the
oldest runs after the new session exists; if that housekeeping fails the sign-in still works and the
next sign-in does it again. `POST /api/auth/logout-all` ends all of them (the storefront offers it as
"התנתקות מכל המכשירים" in the menu, and in the header from 1280 px); it only signs out here once the API
has confirmed, so a visitor is never told other devices were signed out when that is not known.
A session that was ended, has expired or whose account is gone is refused with the same `401` as
a token that never existed, and an expired one is removed on the spot. An index on `sessions`
(`userId`, `createdAt` descending: `userId_createdAt`) serves both of these.

**Passwords.** A new password is at least 8 and at most 128 characters, counted as sent and as hashed (Unicode
NFKC), of any kind: no rule about letters or digits, spaces and any script allowed, never trimmed. It is
refused (`400 invalid_input` naming `password`, never why) if it has a lone surrogate, is the email of the
account, or is one of 2086 common passwords (exact match after NFKC and lower case). The form checks the same
rules, from `src/features/auth/passwordPolicy.ts` and `rules.ts`, to help the visitor; the API checks them
again. Signing in only needs 1 to 128 characters: an account may be older than the rules.
They are hashed with **scrypt**, which ships with Node (`N=2^15, r=8, p=3`, 32 MiB, a random salt per
account, the parameters written into the hash so they can be raised later) and compared in constant
time. A password is never stored, logged, returned or put in a URL, and neither is the hash.
An unknown email is checked against a decoy hash, so it takes as long as a wrong password.

**Errors** use the usual shape. `400 invalid_input` (the message names the field, never the value),
`401 invalid_credentials` (the same for an unknown email and a wrong password),
`401 unauthorized` (no token, or one that is malformed, unknown, expired or ended; with
`WWW-Authenticate: Bearer`), `409 email_taken` (registration), `429 too_many_attempts` (with
`Retry-After`). Every `/api/auth` answer has `Cache-Control: no-store`.

**Limits and trade-offs worth knowing**

- **Failed sign-ins are limited per email**: five failures within fifteen minutes block that email
  for fifteen minutes, whether or not the account exists. It is kept in the process's memory (see
  `auth/throttle.ts`): it starts again with the process, and every instance would count on its own.
  The cost of scrypt is the other half of the defence. A shared store is the next step if the API
  ever runs on several instances.
- **Sign-in and registration are limited per address** (`middleware/rateLimit.ts`, the numbers in
  `auth/routes.ts`): 30 sign-in attempts per 15 minutes and 10 registrations per hour from one
  address, whether they succeed or not, because what is being protected is the cost of hashing.
  Past the limit the answer is `429 rate_limited` with a `Retry-After`, and the request never
  reaches the account or the hash. An IPv6 address is counted as its /64 network. `/me` and
  `/logout` are cheap and are not limited. The limit is shared by everyone behind one address (a
  school, an office), which is why it is not smaller.
- **Hashing is limited in how many run at once** (`lib/concurrencyGate.ts`): two at a time, eight
  more waiting; beyond that a sign-in or registration is answered `503 server_busy` with a
  `Retry-After` at once. Without it a burst of requests would hash in parallel (32 MiB and a lot of
  CPU each) on a small host and slow or crash every other route, the products included.
- **Which address is counted** depends on `TRUST_PROXY_HOPS`, the number of proxies in front of the
  server (default `2` in production: Cloudflare, then Render's load balancer; `0` elsewhere). Too
  few and every visitor looks like the proxy and shares one limit; too many and a visitor could
  name any address in `X-Forwarded-For` and escape it. Check it after a deployment: see
  [deployment](../docs/deployment.md#client-addresses-and-rate-limits).
- **All of these limits are in the memory of the process.** They start again whenever it restarts
  (a free Render service sleeps and restarts), each instance of a scaled-out API would count on its
  own, and a determined attacker with many addresses is not stopped, only slowed. They are meant to
  make guessing and hashing in bulk impractical for one address on one small host. A shared store
  (such as Redis) is the next step if the API ever runs on several instances; it is not needed now.
- **Registration says that an email is taken.** Without an email to confirm the address by, there
  is no other honest answer; sign-in, which is what an attacker would try, never says.
- There is **no password reset, no email confirmation, no change of password and no account page**
  yet: none of them was asked for.
- An account is identified by its `id` (a UUID). The email is stored in lower case, with a unique
  index.

### Protecting a route

```ts
import { createRequireAuth, getAuth } from '../auth/middleware.ts'

router.get('/', createRequireAuth(authService), (_req, res) => {
  const { user } = getAuth(res) // { id, name, email }
  res.json(/* what belongs to user.id */)
})
```

A request without a live session never reaches the route: it gets `401 unauthorized`. This is the
security boundary. The storefront also hides the checkout from signed-out visitors, but that is only
the experience; the API decides, with the same token, on every request.

### Running it locally

Nothing to configure: authentication needs no environment variable. It needs the database (without
`MONGODB_URI` every `/api/auth` endpoint answers `503 database_not_configured`), and it creates its
two collections and their indexes when the API starts. In development the storefront already finds
the API at `http://localhost:3001`, and the API already allows the Vite dev server's origin.

## Cart

The cart of a signed-in visitor, under `/api/cart`. Every route needs a token, and the cart is always
the one of the session's account, never one named in the request. Every answer is the whole cart as
it is after the change, `{ items: [{ productId, quantity }], updatedAt }` (`updatedAt` is `null` for an
account that has never used its cart), with `Cache-Control: no-store`.

| Endpoint                           | What it does                                                                                              |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `GET /api/cart`                    | The cart (an empty one if there is none).                                                                 |
| `POST /api/cart/items`             | `{ productId, quantity? }`: adds units (one by default) to the product's line, up to 99.                  |
| `PUT /api/cart/items/:productId`   | `{ quantity }`: sets the line's quantity (1–99), making the line if there is none. Repeating it changes nothing. |
| `DELETE /api/cart/items/:productId` | Removes the line. Quietly does nothing when there is none.                                                |
| `DELETE /api/cart`                 | Empties the cart.                                                                                         |

The cart stores **product ids and quantities and nothing else**: no name, no price, no catalog copy,
so it can never show or charge a stale price (an order reads the prices when it is placed). A product
must exist to be put in a cart; a line whose product was removed later stays (it is just an id) and
can still be taken out. The limits are the ones of an order, shared with the storefront in
`src/features/cart/limits.ts`: 1–99 units of a product and **50 different products** (the most one
order can hold, so a cart is always one that can be ordered).

**Errors** use the usual shape: `400 invalid_input` (the message names the field, never the value),
`401 unauthorized`, `409 product_unavailable` (with `details.productIds`), `409 cart_full` (a 51st
different product) and `409 cart_conflict`, `429 rate_limited`.

**How a change is made.** One document per account in the `carts` collection, with a unique `userId`
and a `revision` that counts the changes. A change reads the cart, works out the new lines and writes
them only if the cart is still at the revision it read (a compare-and-swap in one atomic MongoDB
update), then reads and tries again if another change got in first, up to five times. So two changes at
the same moment, from two tabs, are both made, and none is lost. There are no transactions: the cart
is one document. If it keeps losing the race the answer is `409 cart_conflict`, and repeating the
request is safe.

**Limits.** Changing a cart is limited per client address: 300 changes per 15 minutes
(`CART_RATE_LIMITS` in `cart/routes.ts`), checked before the session is looked up. Reading is not
limited. It is kept in the memory of the process, like the sign-in limit.

The storefront keeps the cart in the browser and mirrors it here; how the two are reconciled is in
[`docs/state-persistence.md`](../docs/state-persistence.md).

## Orders

The orders of a signed-in visitor, under `/api/orders`. Every route needs a token, an order always
belongs to the account that placed it, and every answer has `Cache-Control: no-store` (an order holds a
name, a phone number and an address).

| Endpoint                         | What it does                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `POST /api/orders`               | Places an order. Needs an `Idempotency-Key` header. `201` with the order, `200` with the same order for a repeat. |
| `POST /api/orders/lookup`        | Asks which order an attempt made. Body `{ "idempotencyKey": "…" }`. `200` with the account's order, or `404 order_not_found`. |
| `GET /api/orders`                | The account's orders, newest first, paged like the products (`?page=&limit=`, 20 by default, 100 at most).      |
| `GET /api/orders/:orderNumber`   | One of the account's orders. Anyone else's, and one that does not exist, are the same `404 order_not_found`.    |
| `POST /api/orders/:orderNumber/payment/attempts` | Starts a simulated payment attempt. Body `{ "scenario": "…" }` only; needs an `Idempotency-Key`. `201`, or `200` for a repeat. |
| `POST /api/orders/:orderNumber/payment/attempts/:attemptNumber/cancel` | Cancels an attempt that is still processing. |
| `POST /api/orders/:orderNumber/payment/refund` | Refunds a paid order, once (simulated). |

```json
{
  "items": [{ "productId": "GP-P650G", "quantity": 2 }],
  "delivery": {
    "fullName": "…", "email": "…", "phone": "…", "city": "…", "street": "…",
    "houseNumber": "…", "apartment": "", "postalCode": "", "notes": ""
  },
  "expectedTotal": 560
}
```

**The server decides the money.** Only product ids and quantities come from the client. The API reads
the products, works out every unit price, the total, the total before the sale and the savings (whole
shekels), and stores an **immutable snapshot**: the name and price of each line as they were, so a later
change to the catalog changes no order. A price, a name or a total in the body is not read.
`expectedTotal` is what the visitor saw: if it is not what the server works out, nothing is ordered
and the answer is `409 price_changed` with the real `details.total`.

**A retry can never place a second order.** The `Idempotency-Key` (16–128 characters of a UUID-like
token, one per checkout attempt) is stored with the order under a unique `{ userId, idempotencyKey }`
index, together with a digest of what was ordered. The same key with the same request gets the order it
made, even if prices changed since (`200`, not `201`); the same key with a different request is
`409 idempotency_key_reuse`, which names the order that exists in `details.orderNumber` (the account's
own, and nothing else about it): the visitor edited the details after an answer was lost, and the order
cannot be changed. If no order was made under the key, an edited request is simply placed. The browser
repeats a request that timed out (a Render cold start) with the same key, which is why this matters.

**Asking whether an attempt made an order.** `POST /api/orders/lookup` takes `{ "idempotencyKey": "…" }`
(the same 16–128 characters as the header) and needs a token like every order route. It reads and
changes nothing, and it only ever looks among the signed-in account's own orders: a key that only
another account used is the same answer as a key nobody used. The key is in the JSON **body, never in
the address**, so it is in no path, query string or log (the API logs neither bodies nor keys). The
answer is `200` with the order, or `404` with `error.code` `order_not_found`, and like every order
answer it is `Cache-Control: no-store`. **Only that explicit `order_not_found` means that no matching
order exists.** A client must treat anything else (another status or code, an empty or unreadable body,
a plain `404 not_found` from an API that does not have the route) as "cannot verify", and must not place
a new order because of it. A body without a valid key is `400 invalid_input` (the field, never the
value). Like the other reads it has no limit of its own.

**Order numbers** look like `DEMO-7K2M9QX4`: eight characters from an alphabet without look-alike
letters, drawn with `crypto.randomInt` (about 10^12 possibilities), unique by an index. The `DEMO-`
prefix stays: the payment is a simulation.

**What an answer may say.** Orders are written with a majority write concern (`w: 'majority'`,
`wtimeoutMS: 10000`): an order that the database did not confirm in time is `503 write_not_confirmed`
(it may exist; the same request with the same key finds out). An order that a plain read finds and a
majority read does not yet have (a repeat, a lookup or a read right after such a write) is
`503 order_not_confirmed`: never a success, and never `404`, which would let the checkout place a second
order. Whether an order exists is still a plain read. On a single server (CI, development) the majority
is that server, so this shows nothing there; it matters on the Atlas replica set.

**The simulated payment** ([ADR 0014](../docs/adr/0014-demo-payment-state-machine.md)). Nothing is charged
and there is no card field. A new order waits for payment (`payment.state` `awaiting`) for 30 minutes. The
visitor starts an attempt with a `scenario` (`approve`, `decline`, `provider_cancel`, `no_answer`,
`duplicate_approval`), which is stored and is all the client ever says: the payment bodies are strict, so
a status, an outcome or an amount is `400 invalid_input`. The fictional provider decides an attempt 3
seconds after it starts (`no_answer` times out after 20), from the stored scenario alone; the visitor may
cancel it before then. At most three attempts, one processing at a time, and an attempt starts only if it
can end before the order's time. A paid order can be refunded once. The order keeps the timings it was
placed with, and every decision is made on the database's clock (`$$NOW`), checked again by MongoDB when
it writes; a decision that has become due is stored by the next read of the order, in one write, before
it is shown, so a result that was shown is never undone. The list of orders never writes (it says
`pendingUpdate`). `status` stays `placed`, and an order placed before payments existed has
`payment: null`.

**Errors:** `400 invalid_input` (the field, never the value), `400 idempotency_key_required`, `401`,
`404 order_not_found`, `409 product_unavailable` (`details.productIds`; nothing is dropped silently),
`409 price_changed`, `409 idempotency_key_reuse` (`details.orderNumber`), `429 rate_limited`, and the
`503`s above. The payment adds `404 payment_attempt_not_found`, `409 payment_not_open`
(`details.reason`), `409 payment_attempt_active`, `409 payment_attempts_exhausted`,
`409 payment_attempt_settled` (`details.status`), `409 refund_not_allowed` (`details.state`),
`409 idempotency_key_reuse` (`details.attemptNumber`) and `503 database_unavailable`.

**Limits.** Placing an order is limited per client address: 20 per hour, and starting, cancelling and
refunding payments 30 per hour together (`ORDER_RATE_LIMITS` in `orders/routes.ts`), checked before the
session is looked up and in the memory of the process. What was ordered is never changed: there is no
shipping, email, cancelling or editing of an order, and no stock; only its simulated payment moves.
Orders are kept with the account; there is no route that deletes them yet. Three indexes keep the
`orders` collection correct and fast: the unique order number, the unique `{ userId, idempotencyKey }`
and `{ userId, createdAt, _id }` for the history.

## Seed the products

`npm run seed:products` copies `public/data/products.json` to the `products` collection of the
configured database. It needs `MONGODB_URI`, and is meant to be run from a checkout.

```text
Products seed completed
Inserted: 31
Updated: 0
Unchanged: 0
Total source products: 31
Not in source (left untouched): 0
Database: online-store
```

- **Validated first.** The whole file is checked with the storefront's schema (plus the API's id
  rule) before the database is contacted. One bad product stops the run with exit code 1, a list of
  the problems and nothing written.
- **Upsert by `id`.** A new product is inserted, a product that exists is updated, and one that has
  not changed is left as it is. Running it again changes and adds nothing, and the unique index
  `id_unique` on `id` (created first, if missing) makes a duplicate impossible, even from two runs
  at once. Change a product in `products.json`, run it again, and the same document is updated.
- **It never deletes.** A product that is in the database but no longer in the file is left exactly
  as it is, and counted as `Not in source`. Other documents in the collection are never touched.
  Removing products from MongoDB is a deliberate manual step.
- **A different file:** `npm run seed:products -- path/to/products.json`.

`id` is the stable identifier of a product (the manufacturer SKU, as in the storefront's URLs).
MongoDB's `_id` stays internal. The seed also stores each product's `search` text (see above), and
the API does the same when it starts for any product that has none or an older version of it: a
database seeded before the search existed becomes searchable just by starting the API (the log
says `Search text stored for N product(s)`). It also creates the index when it starts. Both do
nothing when there is nothing to do, and the API needs permission to write for them.

## Scripts

Run from the repository root (or without `:server`, inside `server/`):

| Command                | Purpose                                              |
| ---------------------- | ---------------------------------------------------- |
| `npm run dev:server`   | Start with auto-reload (`tsx watch`)                 |
| `npm run test:server`  | Run the tests (Vitest, Node environment, no MongoDB needed) |
| `npm run seed:products` | Copy `public/data/products.json` to MongoDB (see above) |
| `npm run build:server` | Compile to `server/dist` (the server is `dist/server/src/server.js`, next to the storefront files it shares in `dist/src/`) |
| `npm run start:server` | Run the compiled build (what Render runs in production) |
| `npm run check:api`    | Check a running API: health, readiness, products, CORS (see [deployment](../docs/deployment.md#verify-a-deployment)) |
| `npm run typecheck`    | Type-check the site, the tests and the API together  |
| `npm run lint`         | ESLint for the whole repository, API included        |

## Configuration

Settings come from environment variables, validated once at startup (`src/config.ts`): an invalid
value stops the server with a message that names it. Copy [`.env.example`](.env.example) to `.env`
to change them; `.env` is git-ignored.

| Variable       | Default                                          | Meaning                                                                                                   |
| -------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`     | `development`                                    | `development`, `test` or `production`                                                                     |
| `PORT`         | `3001`                                           | Port to listen on                                                                                         |
| `TRUST_PROXY_HOPS` | `0` (`2` in production)                       | How many proxies are in front of the server, so the limits count the visitor (0 to 5)                 |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:4173`    | Browser origins allowed to call the API, comma separated, with no path. **Required in production.**       |
| `MONGODB_URI`  | not set                                          | MongoDB connection string (`mongodb://` or `mongodb+srv://`). It holds the password. **Required in production.** Not set: the API runs without a database. |
| `MONGODB_DB_NAME` | `online-store`                                | Database to use: 1 to 38 letters, digits, `_` or `-`. Use a different one per environment.               |
| `MONGODB_CONNECT_TIMEOUT_MS` | `5000`                             | How long to look for a reachable MongoDB at startup before giving up (100 to 60000).                     |
| `CHAT_URL`, `CHAT_PASSWORD` | not set                             | The chat address of the assistant in n8n (`https://`) and the password of its Basic Auth (user `store`, 20 characters or more). Without both, or with a wrong value, the chat is off and the API says why in its log |
| `CHAT_FEEDBACK_URL` | not set | The webhook of the feedback workflow in n8n (`https://`, same password). Without it, the answers are not rated |

## Production

The API runs on **Render** as the web service `online-store-api`, described by
[`render.yaml`](../render.yaml) at the repository root, with its data in **MongoDB Atlas**. In
production `CORS_ORIGINS` (the site's origin) and `MONGODB_URI` are required, and the connection
string is entered in the Render dashboard, never committed. Render uses `/api/health` as its health
check, and `/api/health/ready` is the check that includes the database. Configuration, how a
change is released, verification commands and troubleshooting are in
[`docs/deployment.md`](../docs/deployment.md). Authentication needs **no new variable and no
secret** (see [Authentication](#authentication)).

## Structure

```text
server/
├── src/
│   ├── server.ts        Entry point: config, database connection, listen, shutdown on SIGTERM
│   ├── app.ts           createApp(): CORS, JSON parsing, routes, 404, error handler
│   ├── config.ts        Environment variables, validated with Zod
│   ├── db/              database.ts (MongoClient, connect, ping, close) and errors.ts
│   ├── auth/            The authentication feature: routes, service, middleware, user and session
│   │                    repositories, passwords (scrypt), tokens, the sign-in limit, schemas
│   ├── cart/            The cart feature: routes, service, repository (revision compare-and-swap),
│   │                    schemas
│   ├── orders/          The orders feature: routes, service (pricing, idempotency), repository,
│   │                    order numbers, schemas
│   ├── products/        The products feature: routes, query parsing, service, repository, filters
│   │                    and search text, filter options, schemas, seed
│   ├── routes/          One router per feature, mounted under /api in routes/index.ts
│   ├── scripts/         Commands run from a checkout (seedProducts.ts)
│   ├── middleware/      requestLogging (ids and the log line), securityHeaders, requestTimeout,
│   │                    rateLimit, notFound and the central errorHandler
│   ├── lib/             HttpError (what a route throws on purpose), logger, clientKey, concurrencyGate,
│   │                    serverTimeouts
│   └── testing/         Test helpers: a free-port server, fixtures, in-memory repositories
├── tsconfig.json        Type-checking, tests included
└── tsconfig.build.json  Production build to dist/
```

`app.ts` builds the app and `server.ts` listens, so the tests run the real app on a free port
without starting the real server. `server.ts` also creates and connects the database and hands it
to `createApp`: the app never opens a connection of its own, and routes receive the database they
need instead of importing a global.

## Tests

`npm run test:server` needs **no MongoDB and no credentials**, so it is what CI runs. The driver is
replaced by a stand-in for the life-cycle tests, a real driver is pointed at an address nothing
listens on to check the failure path, and the entry point is started as a real process to check
that a bad configuration or an unreachable database stops it with exit code 1. The products
service, routes and seed are tested over an in-memory repository, and the real repository is
checked for the exact queries it sends. The search patterns and filters are also evaluated on the
real catalog and compared with the storefront's own search. The seed command is started as a real
process too, to check that invalid data stops it before the database is contacted.

Authentication is tested at each level: the password hashing and the tokens, the request
validation, the sign-in limit (with a clock the test moves), the service (registration, sign-in,
sessions that expire and end), the middleware and the routes over HTTP with in-memory repositories
(including that no answer contains a password, a hash or a token that was not just issued), the
exact queries of the repositories, and CORS for the `Authorization` header.

The cart and the orders are tested the same way: the schemas, the services over in-memory
repositories (pricing, idempotency, the revision retries, ownership), the exact queries of the
repositories, and the routes over HTTP (including that one account can never read or change another's
cart or orders).

The **integration tests** (`*.integration.test.ts`: products, accounts and sessions, carts, orders, the connection)
talk to a real MongoDB. `npm run test:server` skips them, so it is quick and needs nothing. Run them
with `npm run test:integration`, which needs `MONGODB_TEST_URI` and **stops with an error without it**
instead of passing by skipping (CI runs them this way, against a throwaway MongoDB 8 service
container that exists only for the job):

```bash
MONGODB_TEST_URI=mongodb://localhost:27017 npm run test:integration
```

On PowerShell: `$env:MONGODB_TEST_URI="mongodb://localhost:27017"; npm run test:integration`.

The tests only ever use databases named `online_store_test_<random>` and drop them. They never read
`MONGODB_URI`, and `test:integration` refuses a MongoDB Atlas address (`mongodb+srv://` or
`*.mongodb.net`) unless you set `MONGODB_TEST_ALLOW_ATLAS=1` on purpose, so the production cluster is
not touched by accident. Use a MongoDB of your own for them (a local `mongod`, or a container).

It covers what mocks cannot: the unique index, upserts that insert, update and leave unchanged,
that nothing is deleted, paging and counts, the search text and its backfill, and the API over HTTP,
against the real server. It also asks the API over MongoDB and the API over the in-memory repository
the same questions (searches, filters, sorts, pages, filter options) and expects the same answers.
A second file does the same for accounts and sessions: the unique indexes (also when five
registrations of one email arrive at once), the index that expires sessions, that a password is
stored only as a hash, and registration, sign-in, `me` and sign-out over HTTP. The cart and order
files check what only MongoDB can prove: the unique indexes, ten simultaneous first writes of a cart
letting exactly one through, four simultaneous adds all being counted, the same order request sent eight
times at once making one order, and the history being read by its index. They work
in a database of its own named `online_store_test_<random>` and drops it at the end. It never uses
`MONGODB_URI` and never touches your development data.

## Behaviour worth knowing

- **Errors** always have the same shape: `{ "error": { "code": "not_found", "message": "..." } }`.
  A route throws `new HttpError(status, code, message)` for an expected failure. Any other error is
  logged with its stack and the client only gets `500 internal_error`, so internals never leak.
- **Unknown routes** get a JSON `404`, also outside `/api`, and malformed JSON gets `400 invalid_json`.
- **CORS** is an allow-list. A browser origin that is not listed gets no CORS headers, so the browser
  blocks it. Requests without an `Origin` (curl, server to server) are not affected. Credentials are
  deliberately not enabled: authentication uses an `Authorization` header, not cookies, so a page
  of another origin cannot ride on a visitor's session (a request with that header is first
  checked by the browser with a preflight, which the same allow-list answers).
- **Logging:** every line is one JSON object (`lib/logger.ts`, no logging library). Each request
  gets an id (`X-Request-Id`, kept if the caller sends a valid one) and one `request` line when it is
  over (`middleware/requestLogging.ts`): method, path without the query string, status, duration
  and client address. A server error's body carries the id as `requestId`, and its `error` line has
  the same one. Passwords, tokens, headers, cookies, bodies and connection string credentials are
  never written. See [deployment](../docs/deployment.md#troubleshooting-with-the-logs).
- **Response headers** (`middleware/securityHeaders.ts`): `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, a `Content-Security-Policy` that allows nothing and no frames
  (the API only answers JSON), `X-Frame-Options: DENY`, and `Strict-Transport-Security` only when
  the request really came over HTTPS (see `TRUST_PROXY_HOPS`). No framework such as Helmet is used:
  this is all an API that serves JSON needs. Every error answer is `Cache-Control: no-store`.
- **CORS** offers only `GET`, `HEAD`, `POST`, `PUT` and `DELETE` (the last two are the cart's; `PATCH` is
  not offered), the headers `Authorization`, `Content-Type` and `Idempotency-Key`, lets a page read
  `Retry-After` and `X-Request-Id`, and lets a browser keep a preflight answer for ten minutes.
- **Timeouts:** an answer that takes longer than 25 seconds is replaced by `503 request_timeout`
  (the work itself is not stopped). The server keeps idle connections for 65 seconds, longer than a
  proxy keeps its own, so a reused connection is never closed under it (that race shows up as an
  occasional `502`), and a client has two minutes at most to send a request.
- **Request bodies** are limited to 100 kB.
- **One client**: the process has a single `MongoClient`, which owns the connection pool. It is
  never created per request.
- **Graceful shutdown**: on `SIGTERM` or `SIGINT` the server finishes the requests in progress,
  closes the database connection and exits.
- **After startup**, if the database becomes unavailable the driver reconnects by itself. The API
  keeps running and `/api/health/ready` reports `503` until it is back.
