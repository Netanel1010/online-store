# Deployment

The store runs as three parts. Each one is deployed on its own, and nothing secret is committed.
This page is the configuration and the reference; the step-by-step procedures (release, roll back,
incidents, rotating the database password) are in the [runbook](runbook.md), and how the parts fit
together is in the [architecture overview](architecture.md).

| Part     | Where                                                   | Address                                                                                                                       |
| -------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Site     | GitHub Pages (static React build), the primary site     | <https://netanel1010.github.io/online-store/>                                                                                 |
| Site (2) | Vercel (the same site, at the root)                     | <https://online-store-beta-pearl.vercel.app/>                                                                                 |
| API      | Vercel function, at the same address as the second site | <https://online-store-beta-pearl.vercel.app/api> (try [`/api/health`](https://online-store-beta-pearl.vercel.app/api/health)) |
| Database | MongoDB Atlas, database `online-store`                  | Reached only by the API, with the `MONGODB_URI` secret                                                                        |

```text
Browser ── GitHub Pages (React site) ──► Vercel (Express API) ──► MongoDB Atlas
       └── Vercel (the same site) ─────►  GET /api/products…       products collection
```

The site calls the API for the products, the accounts, the signed-in visitor's cart and the orders.
Only the favorites stay in the browser, and the checkout is a demo with no payment (see the
[README](../README.md#-scope--limitations)).

## What is configured where

### Vercel (the API and the second site)

One Vercel project, connected to this repository, builds both from `main`.
[`vercel.json`](../vercel.json) holds its settings:

| Setting         | Value                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| Site build      | `npm run build` with `VITE_BASE_PATH=/` and an empty `VITE_API_URL`: the API is at the same address     |
| API build       | `npm run vercel-build`, which builds `server/dist`                                                      |
| API entry       | [`api/index.js`](../api/index.js): the whole Express app as one function. `/api/...` is rewritten to it |
| Region          | `icn1` (Seoul), next to the database                                                                    |
| Longest request | 30 seconds (`maxDuration`)                                                                              |

Entered by hand in the Vercel project (_Settings → Environment Variables_), for **Production only**, so
that a preview of a branch can never reach the real database:

| Variable                    | Value                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| `MONGODB_URI`               | the Atlas connection string. It holds the password: never commit it                                    |
| `NODEJS_HELPERS`            | `0`, so that Vercel does not add its own request and response helpers to Express                       |
| `CHAT_URL`, `CHAT_PASSWORD` | the address of the assistant in n8n and its password. Without both, the chat is off and the rest works |
| `CHAT_FEEDBACK_URL`         | the webhook of the feedback workflow in n8n. Not set: the answers are not rated                        |
| `VITE_CHAT`                 | `on` to put the chat on the second site. Not set: that site is built without it                        |

**A changed variable takes effect only in a new deployment:** _Deployments → the latest one → Redeploy_.

Everything else is set in `api/index.js`, in the open: `NODE_ENV=production`, the database name
`online-store`, `TRUST_PROXY_HOPS=1` and `CORS_ORIGINS=https://netanel1010.github.io` (scheme and host
only: no path, no trailing slash). The site on Vercel needs no entry there, because it has the same
address as the API. In production the API does not run without `CORS_ORIGINS` and `MONGODB_URI`. All
variables are described in [`server/README.md`](../server/README.md#configuration).

About the second site:

- **`VITE_BASE_PATH`** is the base path of a production build (`vite.config.ts`, validated by
  `scripts/basePath.ts`). Without it, and in every GitHub Pages build, it is `/online-store/`. A value
  that does not start and end with `/` stops the build. On Windows, Git Bash rewrites a bare `/` into a
  Windows path before the build sees it: use `MSYS_NO_PATHCONV=1`, PowerShell, or the CI.
- **Canonical addresses, `og:url` and the sitemap still point at GitHub Pages**, which stays the
  primary site: they come from `SITE_URL` in `src/lib/seo.ts`, not from the base path.
- **Sessions are kept per origin**, so a visitor signs in on each site separately. Accounts, carts and
  orders are the same, because they live in the API.

### GitHub (the site)

The site learns where the API is when it is **built**, from the `VITE_API_URL` variable
([`src/lib/api.ts`](../src/lib/api.ts)). CI sets it from the repository variable `API_URL`:

- **Where:** repository _Settings → Secrets and variables → Actions → Variables_ → `API_URL`.
- **Value:** the API address, `https://online-store-beta-pearl.vercel.app`. It is public, so it is
  a variable, not a secret.
- **Keep it set.** Without it a production build calls a relative `/api/products` on
  `github.io`, which does not exist, and the deploy-time API check is skipped.
- Changing the value needs a new site build (push to `main`, or run the CI workflow manually on
  `main`): the address is baked into the files.
- **`CHAT`**, in the same place, is `on` to put the chat on this site. It also needs a new build.

### Security headers and what GitHub Pages cannot do

The site has a Content-Security-Policy in a `<meta>` tag of **every** page, and the API sends its own
headers ([architecture](architecture.md#security)). The policy is built by
[`scripts/csp.ts`](../scripts/csp.ts) from `VITE_API_URL`, written into the template by `vite.config.ts`
(so the home page, the static pages and `404.html` all have it), and is:

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' <API origin>;
base-uri 'none'; form-action 'self'
```

It has no `'unsafe-inline'`, no `'unsafe-eval'`, no `data:` and no wildcard, and a production build only
(the dev server needs inline code). A change that needs more is a change to `scripts/csp.ts` and
`vercel.json`, with a reason ([ADR 0013](adr/0013-csp-in-a-tag-and-favorites-for-each-person.md)).

|                                                       | GitHub Pages (primary)                                                     | Vercel                                                  |
| ----------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------- |
| Content-Security-Policy                               | `<meta>` tag: the directives a tag can carry                               | tag **and** header, with `frame-ancestors 'none'`       |
| Stops a page from being put in a frame (clickjacking) | **no** (`frame-ancestors` and `X-Frame-Options` need a header)             | yes (`frame-ancestors 'none'`, `X-Frame-Options: DENY`) |
| `X-Content-Type-Options: nosniff`                     | **cannot be sent**                                                         | sent                                                    |
| `Referrer-Policy: no-referrer`                        | cannot be sent (a `<meta name="referrer">` could carry it; none was added) | sent                                                    |
| `Permissions-Policy`                                  | **cannot be sent**                                                         | sent (camera, microphone, geolocation, USB off)         |
| Violation reports, report-only mode                   | **no**                                                                     | not configured                                          |
| `Strict-Transport-Security`                           | sent by GitHub (one year)                                                  | sent by Vercel (two years, with `preload`)              |

A `<meta>` policy is enforced from the moment the browser has read the tag (it comes right after the charset
declaration, before any script), and it ignores `frame-ancestors`, `report-uri` and `sandbox`: they are not
in it, because a browser reports them in the console. So the tag protects against injected scripts, styles,
images and requests, and **not** against the site being framed; that only the Vercel host does.

The policy is written in two places, and checks fail when they are wrong:

- the tag is built from `VITE_API_URL` of the build (`API_URL` for Pages, empty for Vercel), and
  `npm run check:csp` checks every page of `dist/` against it (CI runs it after the build);
- the Vercel header is written out in `vercel.json`, and `scripts/vercelHeaders.test.ts` fails if it is not
  the policy of that build plus `frame-ancestors 'none'`.

To look at a deployed site, from the outside:

```bash
curl -sI https://online-store-beta-pearl.vercel.app/ | grep -i -E "content-security|x-frame|x-content-type|referrer-policy|permissions-policy"
SITE_URL=https://netanel1010.github.io/online-store/ API_URL=https://online-store-beta-pearl.vercel.app npm run check:site
```

The first shows the headers (Vercel only: GitHub Pages sends none of them). `check:site` reads the home page,
a product page and the page for an unknown address, and holds each to the policy of a build for `API_URL` (the
API the site was built for): it fails for a page with no policy, with two, with the tag after something that
loads or in the body, or with a policy that allows anything the site's policy does not: another site in
`connect-src`, `img-src` or any other directive, a directive the site does not have (fonts, frames, workers),
a directive twice, `unsafe-*`, a wildcard, `data:` or a whole scheme. Without `API_URL` it expects no API but
the site itself, so leaving it out fails against production. A violation in a browser is a console error: if a
feature stops working after a change, look there first.

## How a change reaches production

1. A pull request is merged into `main`.
2. The pull request already passed every check of [`ci.yml`](../.github/workflows/ci.yml): `verify`
   (format, lint, typecheck, site and API tests, builds), `integration` (the MongoDB tests, against a
   throwaway MongoDB) and `e2e` (Playwright against the production build and a stub API). On `main` they
   are not run again: `verify` only builds the site and checks the build.
3. The `deploy` job runs next. When `API_URL` is set it first runs
   [`scripts/check-api.mjs`](../scripts/check-api.mjs) against the production API, and only then
   publishes the site to GitHub Pages. A site whose products cannot be loaded is not published.
4. Vercel builds the API and the second site from the same commit **by itself. It does not wait for the
   checks**, so merge a pull request only after its checks have passed. The site on GitHub Pages and the
   API are deployed independently of each other: when a change adds API parameters that the site starts to
   send (as the search and filters did), the site can be live before the API, and until then the older API
   ignores the parameters it does not know and lists every product.

   The cart and the orders are the case where the order matters more. The site sends `PUT` and
   `DELETE` for the cart and an `Idempotency-Key` header with an order, and the API only allows
   them from a browser once it has the version that adds them to its CORS settings. Until Vercel has
   deployed it, a signed-in visitor's cart is kept in the browser only (the site says once that it
   could not be saved in the account, and tries again by itself) and placing an order shows the
   message that the order could not be completed, with its reassurance that a repeat cannot create a
   second order. Nothing is lost or placed twice; it clears up when the API is live. Check it with `STRICT_HARDENING=1 npm run check:api` (below).

To roll back, revert the commit on `main`: CI and Vercel deploy the reverted state.

## Verify a deployment

The production endpoints are public and read-only:

```bash
curl https://online-store-beta-pearl.vercel.app/api/health
# {"status":"ok","uptime":...,"timestamp":"..."}

curl https://online-store-beta-pearl.vercel.app/api/health/ready
# {"status":"ok","database":"up"}

curl "https://online-store-beta-pearl.vercel.app/api/products?limit=1"
# {"items":[{...}],"page":1,"limit":1,"total":...,"totalPages":...}
```

`npm run check:api` runs the full check that the deploy job uses (ready, health, products, CORS for
the site and not for other origins, one product, `404 product_not_found`):

```bash
API_URL=https://online-store-beta-pearl.vercel.app SITE_ORIGIN=https://netanel1010.github.io npm run check:api
```

On PowerShell:

```powershell
$env:API_URL="https://online-store-beta-pearl.vercel.app"; $env:SITE_ORIGIN="https://netanel1010.github.io"; npm run check:api
```

`npm run check:site` does the same for the deployed site, from outside (the home page mounts the app under
`/online-store/`, a static product page has its canonical address and structured data, the sitemap lists it,
an unknown address answers 404 with `noindex`, and every one of these pages carries the policy for `API_URL`
and allows no other site):

```bash
SITE_URL=https://netanel1010.github.io/online-store/ API_URL=https://online-store-beta-pearl.vercel.app npm run check:site
```

Both run in `smoke.yml`, by hand ([runbook](runbook.md#the-smoke-test)).

`WAIT_SECONDS` (default 300) is how long it waits for the API to answer and to reach its database.

`npm run check:api` also compares the catalog the API serves with `public/data/products.json`, the one source
of the catalog (the seed copies it to MongoDB and the build writes the static pages from it), and
names the products that are missing, extra or different. The deploy job runs before a changed file
has been seeded, so a difference is only a warning there; after the seed, run it with
`STRICT_HARDENING=1` to make it an error.

`npm run check:api` also reports the HTTP hardening of the API (security headers, CORS, caching; see
[the server README](../server/README.md#behaviour-worth-knowing)). Among them: a preflight answer
that allows `GET`, `POST`, `PUT` and `DELETE` (and not `PATCH`), and the `Authorization` and
`Idempotency-Key` headers. In the deploy job these are
**warnings**, because that job checks the API that is deployed at that moment, which is the one
before the change being deployed. After Vercel has deployed a new API, run it by hand with
`STRICT_HARDENING=1` to make a missing header an error:

```bash
STRICT_HARDENING=1 API_URL=https://online-store-beta-pearl.vercel.app SITE_ORIGIN=https://netanel1010.github.io npm run check:api
```

## Updating the products

The catalog lives in MongoDB and is served by the API, but its source is
[`public/data/products.json`](../public/data/products.json).

1. Edit `products.json` and merge the change.
2. Copy it to the target database with `npm run seed:products` (see
   [Seed the products](../server/README.md#seed-the-products)). It validates the file first, inserts
   new products, updates changed ones and **never deletes**. Pointing it at production means
   running it from a checkout with the production `MONGODB_URI` in your shell or in the git-ignored
   `server/.env`; take care not to leave that file around.
3. The static SEO pages and the sitemap are generated at build time from the same file
   ([`docs/seo.md`](seo.md)), so the merge also redeploys the site with the new pages. The file is
   the only source: it is not published with the site, and `npm run check:api` reports a difference
   between it and what the API serves, which is what is left to do when the seed has not been run.

The seed also creates the indexes of the products and stores, with each product, the text the API's
search works on.

A product removed from `products.json` stays in MongoDB until it is removed by hand.

## Indexes of the database

`server/src/server.ts` creates the indexes when the API starts as a server, on a computer for example.
**The function on Vercel does not**: it only connects. The indexes of production exist already. A change
that adds or alters an index of the accounts, carts or orders needs one start of the API as a server with
the production `MONGODB_URI`; for the products, `npm run seed:products` is enough. The database user needs
the permission to write and to create indexes.

## Authentication in production

Authentication ([`server/README.md`](../server/README.md#authentication)) needs **no new secret and
no new variable**: sessions are random tokens kept (as a digest) in MongoDB, not signed values.

- The `users` and `sessions` collections have indexes of their own ([above](#indexes-of-the-database)): a
  unique email, a unique token digest, the one that expires sessions and `userId_createdAt` on the account
  of a session.
- The site sends the token in an `Authorization` header, so `CORS_ORIGINS` must name the site's
  origin exactly (it already does). No cookies are used, so nothing about cookies, `SameSite` or
  third-party cookie settings needs configuring, and Safari works.
- Accounts of the first, browser-only version of the site were never on a server: visitors register
  again, and those old records are removed from their browsers when the site loads.
- The limit on failed sign-ins is in the memory of each instance of the function: a new instance
  starts from zero.
- Nothing in the `products` collection is read or changed by authentication.

To check it by hand against the deployed API (use a throwaway address; the account stays):

```bash
curl -s -X POST "$API_URL/api/auth/register" -H 'Content-Type: application/json' \
  -d '{"name":"Check","email":"check-1@example.com","password":"<a password of 8 or more characters that is not a common one>"}'
curl -s "$API_URL/api/auth/me" -H "Authorization: Bearer <the token of the answer>"
```

## Carts and orders in production

Carts ([`/api/cart`](../server/README.md#cart)) and orders ([`/api/orders`](../server/README.md#orders))
need **no new secret and no new variable**. They use the same database and the same session token as
authentication.

- They have indexes of their own ([above](#indexes-of-the-database)): `carts` has a unique `userId` (one
  cart per account), and `orders` a unique `orderNumber`, a unique `{ userId, idempotencyKey }`, and
  `{ userId, createdAt, _id }` for the order history.
- Both are protected by the session of the account: a request without a live session is `401`, and
  an account can only ever see its own cart and its own orders.
- Orders hold the delivery details that were typed in (a name, a phone number and an address).
  There is no route that deletes an account or its orders yet. The checkout says that the order and
  the details are kept in the account.
- Nothing in the `products` collection is changed by a cart or an order. They only read it, to refuse
  a product that is not there and to price an order.
- The order and cart limits are in the memory of the instance like the others (below).

To check them by hand against the deployed API, with the token of a throwaway account:

```bash
curl -s "$API_URL/api/cart" -H "Authorization: Bearer <token>"
# {"items":[],"updatedAt":null}
curl -s "$API_URL/api/orders" -H "Authorization: Bearer <token>"
# {"items":[],"page":1,"limit":...,"total":0,"totalPages":...}
```

## Client addresses and rate limits

Sign-in and registration are limited per client address (see
[the server README](../server/README.md#authentication)), and so are the routes that change data
for a signed-in visitor: placing an order (20 an hour) and changing a cart (300 in 15 minutes), see
[Carts and orders in production](#carts-and-orders-in-production). The address the server sees is the one in
`X-Forwarded-For`, read from the right past the proxies it trusts: `TRUST_PROXY_HOPS`. It is `1` in
`api/index.js`, because Vercel replaces the header with the visitor's address.

Check it if Vercel changes this, or if a visitor is refused for no reason. Make a request, look for `"ip"`
in its line in the Vercel logs (see [Troubleshooting with the logs](#troubleshooting-with-the-logs)) and
compare it with your own public address (for example `curl https://api.ipify.org`):

- it is your address: the setting is right;
- it is an address that is not yours and is the same for every request: too few proxies are trusted, so
  every visitor shares one limit. Raise `TRUST_PROXY_HOPS`;
- it is whatever you put in an `X-Forwarded-For` header you sent yourself: too many are trusted.
  Lower it.

The limits are in the memory of each instance of the function. They are not shared between instances,
and a new instance starts from zero.

## Operating notes

- **Cold starts.** After a pause Vercel starts the function again for the first request. Measured once,
  after 20 idle minutes: 1.5 seconds, with the connection to the database. The site is ready for a slower
  answer too: the HTML tells the browser to open its connection to the API before any script runs (a
  `preconnect`), a read that fails is repeated (up to three attempts, 30 seconds each), a listing that is
  still loading after four seconds explains why, and a returning visitor sees the products they already
  have at once (see the `Cache-Control` of the product reads).
- **Cached products.** Vercel keeps the answers of the product reads close to the visitor for a minute, and
  may use them for up to an hour more while it asks for new ones. A change to the catalog can take that long to show.
- **Moving the site to another address** means changing `CORS_ORIGINS` (`api/index.js`) and `SITE_URL`
  ([`src/lib/seo.ts`](../src/lib/seo.ts)).
- **Logs** of the API are in the Vercel project (see
  [Troubleshooting with the logs](#troubleshooting-with-the-logs)). They never contain the
  connection string, a password or a token, and a client only gets a generic `500 internal_error`
  with a `requestId` to quote.

## Troubleshooting with the logs

Every line the API writes is one JSON object (`level`, `time`, `msg` and fields), in the Vercel project
under **Logs**. Search for a field value, for example `"status":500` or a `requestId`. Vercel keeps the
logs only for a short time, so look soon.

Each request ends with one line, `"msg":"request"`:

```json
{
  "level": "warn",
  "time": "2026-10-06T17:14:51.776Z",
  "msg": "request",
  "requestId": "5d0f…",
  "method": "GET",
  "path": "/api/products",
  "status": 404,
  "durationMs": 6.6,
  "ip": "198.51.100.23"
}
```

`info` is a success, `warn` a 4xx or 5xx (a 5xx also has `"outcome":"server error"`), and a request
the client abandoned has `"aborted":true`. Successful `/api/health` checks are not logged. The query
string, headers, cookies, bodies, passwords and tokens are
never logged, and a connection string's password is replaced by `***`.

- **A visitor reports an error.** The API's answer to a server error is
  `{"error":{"code":"internal_error","message":"...","requestId":"5d0f…"}}`, and every answer has an
  `X-Request-Id` header (visible in the browser's network tab). Search the logs for that id: the
  `"level":"error"` line has the message, the `stack` and the `cause`; the `request` line has the
  status and the time it took.
- **The site is slow.** Search `"durationMs"` and look for large values. The first request after a
  quiet period is a cold start (see [Operating notes](#operating-notes)), not a bug.
- **A request was refused.** `"status":429` is a rate limit (`rate_limited`, or `too_many_attempts`
  for one email) and `"status":503` with `server_busy` or `request_timeout` is load.
- **Is the client address right?** The `ip` of your own request should be your public address
  (see [Client addresses and rate limits](#client-addresses-and-rate-limits)).
- **A caller can name its own request.** An `X-Request-Id` of 8 to 64 letters, digits, `.`, `_` or
  `-` is kept, so a request can be followed from the site to the API; anything else is replaced.

## Troubleshooting

| Symptom                                                                                         | Likely cause and what to check                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The site shows its error state instead of products                                              | `/api/health/ready` first. Then the browser console: a CORS error means `CORS_ORIGINS` does not match the site's origin; a request to `github.io/api/...` means the site was built without `API_URL`.                                                                                                                      |
| `/api/health/ready` answers `503` with `down`                                                   | Atlas is unreachable: check the `MONGODB_URI` secret (special characters in the password must be URL-encoded) and Atlas _Network Access_. The function has no fixed address, so the list has to allow access from anywhere (`0.0.0.0/0`).                                                                                  |
| Every route but `/api/health` answers `503 database_unavailable`                                | The same: the function runs, but could not connect to Atlas.                                                                                                                                                                                                                                                               |
| `/api/products` answers `200` with no items                                                     | The collection is empty: run `npm run seed:products` against that database.                                                                                                                                                                                                                                                |
| Every `/api` address answers `500`, `/api/health` too                                           | The function stops while it starts, and the Vercel logs name the invalid variable. Production requires `MONGODB_URI`: check that it is set for Production, and redeploy.                                                                                                                                                   |
| The chat says that it is not available                                                          | [The chat does not answer](runbook.md#the-chat-does-not-answer).                                                                                                                                                                                                                                                           |
| Sign-in or registration says the server cannot be reached                                       | `/api/health/ready`; a request to `github.io/api/...` means the site was built without `API_URL`; a CORS error means `CORS_ORIGINS` does not match the site's origin.                                                                                                                                                      |
| A visitor sees "גרסה חדשה של האתר זמינה" (a new version of the site is available)               | A page of the site could not be loaded, which is normal for someone who had the site open during a deployment: the file their old version asks for no longer exists. They reload the page (the button offers it) and it is fixed. If it happens to everyone, the deployment of the site is broken: check the Pages deploy. |
| A visitor's cart is not kept in the account, or placing an order says it could not be completed | The new API is not deployed yet, or its CORS settings are older than the site: a CORS error on `PUT`/`DELETE` `/api/cart…` or on `POST /api/orders` in the browser console. Wait for Vercel, then run `STRICT_HARDENING=1 npm run check:api`.                                                                              |
| Visitors are signed out after a deploy                                                          | They should not be: sessions are in MongoDB. Check that the `sessions` collection still has its documents and that `MONGODB_DB_NAME` in `api/index.js` did not change.                                                                                                                                                     |
| The deploy job fails at "Check the production API"                                              | The step prints which check failed. The same command can be run by hand (above).                                                                                                                                                                                                                                           |
