# Deployment

InsightFlow is one Cloudflare project in `app/`: a Worker that serves the dashboard and tracker files as static
assets and handles `/i` (ingest) and `/api/*`, two Durable Object classes, and one D1 database. Everything fits the
Workers Free plan; see [architecture.md](architecture.md) for the limits and the capacity they allow.

The project uses the `cf` CLI (`cloudflare.config.ts`), not Wrangler.

## First deploy

```bash
(cd sdk && npm install)                 # the app build also builds the tracker
cd app
npm install
npx cf auth login                       # once per machine

# Two random secrets, 32+ characters each. Keep this file out of git (and safe: losing PEPPER locks every
# account out, because stored password hashes depend on it).
node -e "const c=require('crypto');console.log(JSON.stringify({JWT_SECRET:c.randomBytes(32).toString('base64url'),PEPPER:c.randomBytes(32).toString('base64url')}))" > ../prod-secrets.json

npx cf deploy --secrets-file ../prod-secrets.json
```

`cf deploy` builds the tracker (`sdk/`) and the dashboard, creates the D1 database on the first run, reconciles the
Durable Object classes and prints the Worker URL (`https://insightflow.<your-subdomain>.workers.dev`).

Then create the tables in the new database:

```bash
npx cf d1 list                                  # note the id of the "insightflow" database
npx cf d1 migrations apply <database-id>
```

Check it: `curl https://insightflow.<your-subdomain>.workers.dev/api/health` → `{"status":"ok"}`.

## Optional: AI analyst

Without a key, the AI page answers with the rules engine. To use Claude:

```bash
npx cf workers secrets update ANTHROPIC_API_KEY --worker insightflow --text "<key>"
```

Each project can make up to 300 model calls a day (`AI_CALLS_PER_DAY` in `app/worker/routes/ai.ts`).

## Updates

```bash
cd app && npx cf deploy                         # secrets stay as they are
npx cf d1 migrations apply <database-id>        # only when app/migrations/ has a new file
```

Durable Objects restart on deploy. Open sessions are restored from their last snapshot (at most a minute old); see
"Known limits" in the architecture doc.

## Custom domain

Add the domain to Cloudflare, then add a route or custom domain for the `insightflow` Worker in the dashboard
(Workers → insightflow → Settings → Domains & Routes). Install snippets use the origin the dashboard is opened on, so
nothing else changes.

## Local development

```bash
(cd sdk && npm install && npm run build)        # puts tracker.js and recorder.js into app/public
cd app
cp .dev.vars.example .dev.vars                  # local secrets for cf dev
npx cf dev -- --port 5190 --strictPort          # dashboard + Worker + DOs + D1, all local
npm run db:migrate:local -- http://localhost:5190   # first run only: create the local tables
```

Local data lives in `app/.cloudflare/state/`. Delete that folder to start from an empty database.

Tests:

```bash
cd sdk && npm test                              # tracker, identity, replay recorder/player
cd app && npm test                              # dashboard engine (Node) + Worker and Durable Objects (workerd)
cd e2e && npx playwright test                   # real Chromium visitors → local stack → dashboard
cd e2e && APP_URL=https://insightflow.<your-subdomain>.workers.dev npx playwright test   # same, against a deploy
```

The end-to-end suite registers a fresh account and project on whichever deployment it targets.
