# Production runbook

The procedures for running the store in production: releasing, checking, rolling back and handling
the things that go wrong. It tells you **what to do**; the configuration behind each step, and the
symptom-by-symptom table, are in [`deployment.md`](deployment.md), which this page does not repeat.

## Who and what

There is one owner (the repository owner, [Netanel1010](https://github.com/Netanel1010)) and no
on-call rota or escalation chain. Access to these places is needed:

| Place                                  | What it is for                                                                                                                      |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| GitHub repository                      | merging, Actions logs, the `API_URL` and `CHAT` variables (_Settings → Secrets and variables → Actions → Variables_)                |
| Vercel, the project of the API         | the logs and the deployments of the API and the second site, its environment variables (`MONGODB_URI`, `CHAT_URL`, `CHAT_PASSWORD`) |
| MongoDB Atlas, database `online-store` | the data, the database user, _Network Access_                                                                                       |
| n8n, on a server of its own            | the assistant behind the chat. The store works without it                                                                           |

| Part           | Address                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Site (primary) | <https://netanel1010.github.io/online-store/>                                                                                                                                                                 |
| Site (second)  | <https://online-store-beta-pearl.vercel.app/> (the same site at the root, [deployment](deployment.md#vercel-the-api-and-the-second-site))                                                                     |
| API            | <https://online-store-beta-pearl.vercel.app/api> ([`/api/health`](https://online-store-beta-pearl.vercel.app/api/health), [`/api/health/ready`](https://online-store-beta-pearl.vercel.app/api/health/ready)) |

## Is it up?

```bash
curl -s https://online-store-beta-pearl.vercel.app/api/health/ready
# {"status":"ok","database":"up"}
```

- **A few seconds, then `ok`:** Vercel had to start the function after a pause. That is normal.
- **`500` for this address and every other:** the function stops while it starts, usually because
  `MONGODB_URI` is missing or invalid. The Vercel logs name the variable.
- **`503` with `"database":"down"`:** the API is running but cannot reach Atlas: go to
  [The site shows an error instead of products](#the-site-shows-an-error-instead-of-products).
- **The full check** (what the deploy job runs, and more): `npm run check:api`, see
  [Verify a deployment](deployment.md#verify-a-deployment).

## Release a change

1. Merge the pull request into `main` **only after its checks have passed** (`verify`, `integration`,
   `e2e`). They are not run again on `main`, and Vercel deploys without waiting for anything.
2. `verify` builds the site, and `deploy` checks the production API and publishes GitHub Pages. Vercel
   builds the API and the second site from the same commit. Watch the _Actions_ tab and _Deployments_ in the
   Vercel project.
3. When both are live, run the strict check from a checkout. It turns the hardening and catalog
   warnings of the deploy job into errors, and shows whether the API has caught up with the site:

   ```bash
   STRICT_HARDENING=1 API_URL=https://online-store-beta-pearl.vercel.app SITE_ORIGIN=https://netanel1010.github.io npm run check:api
   ```

4. Run `SITE_URL=https://netanel1010.github.io/online-store/ API_URL=https://online-store-beta-pearl.vercel.app npm run check:site`:
   the home page mounts the app, a static product page and the sitemap are there, an unknown address
   answers 404, and each page carries the Content-Security-Policy for that API and allows no other site.
5. Open the site and look at the home page, a product, the cart and (signed in) "my orders".

**Order matters when a change adds API behaviour that the site uses.** The site can go live minutes
before the API. Until Vercel has deployed it, a signed-in visitor's cart is kept in the browser only
and placing an order says it could not be completed (nothing is lost or placed twice), and the home
page, cart and favorites show errors if the API does not know a new query parameter. Check the API
first when the change is of this kind. Details: [How a change reaches
production](deployment.md#how-a-change-reaches-production).

## Roll back

Revert the commit on `main` (`git revert <sha>`, through a pull request): CI and Vercel deploy the
reverted state. Things to know:

- **Data is not rolled back.** The API has no migrations, so a
  revert never touches the data, and the seed never deletes: a product added to MongoDB stays there.
- **Sessions survive a deploy or a rollback** (they are in MongoDB). Visitors are not signed out.
- A rollback that removes API parameters the site still sends has the same ordering problem as a
  release: revert both in one commit.
- **Pages keeps the last good site if `deploy` fails**, because nothing is published unless the job
  succeeds. Vercel is separate: a build that fails leaves the previous version running.

## A deploy failed

| Where it failed                                     | What it means and what to do                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verify`, `integration` or `e2e`, on a pull request | Nothing was deployed. Fix the failing check on the branch, and do not merge before it passes. A Playwright failure keeps its report and traces as an artifact for 7 days.                                                                                                                                           |
| `verify`, on `main`                                 | GitHub Pages was not published, but Vercel may have deployed the same commit. Fix it or [roll back](#roll-back).                                                                                                                                                                                                    |
| `deploy` → "Check the production API"               | The step prints which check failed; run the same command by hand ([above](#is-it-up)). It waits up to five minutes for the API to be ready; a check that still fails is real.                                                                                                                                       |
| `deploy` → `Cannot find package …`                  | The deploy job runs `scripts/check-api.mjs`, which imports from the repository, so the job must install the production dependencies (`npm ci --omit=dev --ignore-scripts`, already in `ci.yml`). A missing package means that step was removed or a new import needs a package that is not a production dependency. |
| `deploy` → publishing to Pages                      | Re-run the job from the Actions tab. The site that was live before stays live.                                                                                                                                                                                                                                      |
| Vercel shows a failed deployment                    | Open its build log. The old version keeps running. A deployment that succeeded but answers `500` everywhere has an invalid variable: the runtime logs name it.                                                                                                                                                      |

A manual redeploy of the site, without a code change, is _Actions → CI → Run workflow_ on `main`.

## The site shows an error instead of products

Work from the outside in and stop at the first thing that is wrong:

1. `curl …/api/health/ready` (above). `database: down`: step 4.
2. Open the site's browser console and network tab.
   - A request to `github.io/api/…`: the site was built without `API_URL`. Set the repository
     variable and rebuild (push to `main`, or run the workflow).
   - A CORS error: `CORS_ORIGINS` in `api/index.js` must be exactly the site's origin
     (`https://netanel1010.github.io`, no path, no trailing slash).
3. `curl …/api/products?limit=1`: `503 database_unavailable` means the function could not connect to
   Atlas (step 4); `200` with no items means the collection is empty (run `npm run seed:products` against
   that database).
4. Atlas unreachable: the `MONGODB_URI` secret (special characters in the password must be
   URL-encoded) and Atlas _Network Access_, which must allow access from anywhere: the function
   has no fixed address.
5. The Vercel logs ([next section](#find-what-happened-to-a-request)).

The same table, by symptom, is [Troubleshooting](deployment.md#troubleshooting).

## The chat does not answer

The store does not depend on the chat, so this is never urgent. The question goes from the site to the
API, to n8n, and to the model.

1. **There is no chat button.** The site was built without it: the repository variable `CHAT` (GitHub Pages) or
   `VITE_CHAT` in the Vercel project (the second site) must be `on`, and the site rebuilt.
2. **The chat says that it is not available, every time.** Look for `The chat is off` in the Vercel logs: the
   reason is next to it. Check `CHAT_URL` and `CHAT_PASSWORD` for Production, copied from their source and not
   from a masked field in n8n, and **redeploy**.
3. **The variables are right.** Check that the server of n8n is up and that the workflow is published, and look
   at its latest executions. A free model that reached its daily quota also stops here.
4. **It fails only now and then.** The API gives up after 22 seconds. Several questions at once can take longer.

To switch the chat off, remove `CHAT_URL` in Vercel and redeploy (it answers that it is not available), or set
`CHAT` to `off` and rebuild GitHub Pages (the button is gone there).

## The smoke test

`smoke.yml` runs only by hand (_Actions → Smoke → Run workflow_). It runs the
two checks above against production, **read-only**: `check-api.mjs` with `STRICT_HARDENING=1`, then
`check-site.mjs` (given the same `API_URL`, the API the site was built for). It is skipped while the
repository variable `API_URL` is not set. A failed run changes nothing that is live.

| It fails at…                                       | Most likely, and what to do                                                                                          |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `/api/health/ready` did not report the database up | Atlas or Vercel is down: [The site shows an error instead of products](#the-site-shows-an-error-instead-of-products) |
| a hardening or "catalog differs" line              | A header was lost, or `products.json` was merged and not seeded: [Change the catalog](#change-the-catalog)           |
| `sitemap.xml` or the home page of the site         | The Pages deployment is broken or was never made: look at the last `deploy` run                                      |
| `Cannot find package …`                            | The install step of the workflow was removed, or a script imports a package that is not a production dependency      |

Run it by hand after a deploy, or when the site looks broken.

## Lighthouse

`lighthouse.yml` (pull requests, and by hand) checks the accessibility, best practice, SEO and layout
shift of three pages against the budgets in `lighthouserc.json`, on a local build with a stub API. It
is not a deploy gate. When it fails, the job keeps the reports for 7 days (the `lighthouse-reports`
artifact: open the HTML files). To change a budget, edit `lighthouserc.json` in the same pull request
as the change that needs it, with the reason. The weight of the first page is a separate budget in
`verify` (`npm run check:bundle`).

## Find what happened to a request

Every API answer has an `X-Request-Id` header, and a server error also carries it as
`error.requestId`. A visitor who reports a problem can read it in the browser's network tab.

1. The Vercel project → **Logs**.
2. Search for the id. The `"level":"error"` line has the message, stack and cause; the
   `"msg":"request"` line has the status and `durationMs`.
3. For slow requests search `"durationMs"`; for refusals `"status":429` (a rate limit) or
   `"status":503` (`server_busy` or `request_timeout`).

What a line looks like, and what is never logged, is in
[Troubleshooting with the logs](deployment.md#troubleshooting-with-the-logs). Logs are only as
long-lived as Vercel keeps them, which is short: look soon.

## Check that the client address is right

The rate limits count visitors by the address in `X-Forwarded-For`, read from the right past
`TRUST_PROXY_HOPS` proxies (1 on Vercel). Check it if Vercel changes its network: make a request, find its
line in the logs, and compare `ip` with your own public address.
The three outcomes and what to change are in
[Client addresses and rate limits](deployment.md#client-addresses-and-rate-limits).

## Change the catalog

1. Edit [`public/data/products.json`](../public/data/products.json) and merge it.
2. Copy it to production: `npm run seed:products` from a checkout, with the production `MONGODB_URI` in
   your shell or in the git-ignored `server/.env`. It validates first, inserts and updates, and never
   deletes. Do not leave the production URI in a file afterwards.
3. Run `STRICT_HARDENING=1 npm run check:api`: it names any product that is missing, extra or different
   between the file and the API.
4. A product removed from the file stays in MongoDB until it is removed by hand in Atlas.

The merge also rebuilds the static SEO pages and the sitemap from the same file
([SEO](seo.md)). Details: [Updating the products](deployment.md#updating-the-products).

## Rotate the database password

Do this when the password may have been exposed, and otherwise from time to time.

1. In Atlas, change the password of the database user (or create a new user and delete the old one
   after the switch). URL-encode special characters in the new password.
2. Replace `MONGODB_URI` in the Vercel project (_Settings → Environment Variables_, Production). Never put
   it in a committed file.
3. **Redeploy** (_Deployments → the latest one → Redeploy_): a running deployment keeps the old value. Then
   `/api/health/ready` answers `database: up`.
4. Visitors stay signed in: sessions are in the database, not signed with the password.

If the connection string was committed or posted anywhere, treat it as exposed and rotate it at once;
the repository has a test that fails when a credential-shaped string is tracked, and GitHub's push
protection is the second line.

## Other settings

| Change                            | Where                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| The number of trusted proxies     | `TRUST_PROXY_HOPS` in [`api/index.js`](../api/index.js) (0 to 5)                                                                |
| The site moves to another address | `CORS_ORIGINS` in [`api/index.js`](../api/index.js), `SITE_URL` in [`src/lib/seo.ts`](../src/lib/seo.ts), then rebuild the site |
| The API moves to another address  | The repository variable `API_URL`, then rebuild the site (the address is baked into the files)                                  |
| The Node version                  | [`.nvmrc`](../.nvmrc) for CI; _Settings_ of the Vercel project for the API                                                      |

## Dependency and security alerts

- There is **no Dependabot** and no scheduled run: dependencies change only when you update them.
- **`security.yml`** runs `npm audit --omit=dev --audit-level=high` and CodeQL on pull requests and
  by hand. It is **not a deploy gate**: a red result is a to-do, not an outage. Fix the
  advisory, or dismiss a false alert with the reason (CodeQL may report a missing rate limit on a route
  that the in-house limiter covers, [ADR 0010](adr/0010-in-house-limits-and-headers.md)).

## What this repository does not give you

State these before relying on the system for anything that matters:

- **No backups or restore procedure** are defined here. Decide what Atlas keeps for the cluster's
  plan before the data matters.
- **No metrics or alerting.** The only signals are the logs, the health endpoints and the deploy job.
- **No way to delete an account or its orders.** Removing a person's data is a manual operation in
  Atlas, across `users`, `sessions`, `carts` and `orders` (all keyed by the account's `userId`). Orders
  hold the name, phone and address that were entered.
- **No shared rate limits.** Each instance of the function counts on its own; see
  [ADR 0010](adr/0010-in-house-limits-and-headers.md).
