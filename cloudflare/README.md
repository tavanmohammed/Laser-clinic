# Laser Clinic: Cloudflare staging migration

This is an alternate deployment, not an instruction to replace Render immediately. Render backend code remains intact. The Worker serves the built React frontend and API on one origin, and uses a dedicated D1 database. It has no persistent Node server or paid compute requirement. The existing Vite API default still targets Render unless `VITE_API_URL=/` is used for the Cloudflare build.

## Local test (no account or client data required)

From the repository root in PowerShell:

```powershell
cd frontend
npm ci
$env:VITE_API_URL="/"
npm run build
cd ../cloudflare
npm ci
Copy-Item .dev.vars.example .dev.vars
npm test
npx wrangler d1 migrations apply laser-clinic-staging --local
npx wrangler dev --local --port 8799
```

Open `http://localhost:8799/admin-login` with the synthetic password in .dev.vars. Test all 41 treatments, two technicians, conflicting shared-laser bookings, non-laser parallel bookings, hours, archive/restore, historical pricing, and admin-only routes. Use only synthetic contacts. The current staging config disables email intentionally.

## Hosted staging on the free plan

1. In your Cloudflare account, create a **new empty D1 database** named `laser-clinic-staging` on the free plan. Do not upload actual customer records. In `wrangler.jsonc`, replace the placeholder database ID with this staging database ID.
2. Run `npx wrangler login` from the cloudflare directory (browser approval; never share a Cloudflare API token here). Confirm the correct account and target database.
3. Apply schema and catalog migrations with `npx wrangler d1 migrations apply laser-clinic-staging --remote`. This adds only empty tables and the original 41 public treatments.
4. Use `npx wrangler secret put ADMIN_PASSWORD` and `npx wrangler secret put JWT_SECRET` with a unique 12+ character admin password and random 32+ character JWT signing secret. Do not use the sample values in hosted staging or production.
5. Build the React frontend with `VITE_API_URL=/` as above. Run `npx wrangler deploy` and test the returned workers.dev URL with synthetic data. Do not change DNS or turn off Render.
6. Check Worker CPU usage against the 10 ms Free-plan limit, request limits, D1 usage, rates, and real concurrent booking behavior. Local tests cannot prove hosted CPU/time limits. Confirm privacy/data-location requirements and customer-data processing authorization with the client before putting actual records on a new provider.

## Email

Staging has email disabled. For production, configure a verified sending domain with Resend (free-tier quotas apply). Set `EMAIL_MODE=resend`, `EMAIL_FROM`, and `EMAIL_ADMIN_TO` as Worker variables; store `RESEND_API_KEY` as a sending-only secret, never in Git. Test confirmation and clinic alert with synthetic email addresses. Messages currently use a basic text format and do not include customer free-form notes. Review content, branding, quota monitoring, and abuse controls before cutover. Never enable paid overages.

## Customer data migration and production cutover (do not do yet)

- Confirm the production backup and prepare a **fresh** isolated local restore from the most recent production archive. Freeze old booking/admin writes for the final sync so there are no concurrent changes in different databases. Do not stop the old public site until the new app has been fully verified.
- The export tool reads only a loopback MongoDB URI. Install dependencies in the old backend and supply the local restored database path. It exports catalog, technicians, hours, rules, and booking snapshots, keeping IDs, existing prices and customer details; legacy overlaps are preserved as imported rows and still block future conflicting bookings.
- Example (choose a private path outside the Git repository): `node cloudflare/export-local-mongo.cjs mongodb://127.0.0.1:27018/laser_restore_test C:\Users\you\laser-data.sql`. The SQL contains private customer data. Never commit, share in chat, or put in public staging. Keep encrypted/access-controlled backups.
- Create a **separate production D1 database** after client authorization, privacy/location review and hosted staging acceptance. Apply schema/catalog migrations. Import into a fresh production DB only after reconciling current records with the final backup. Compare all collection counts, appointment IDs/prices/statuses, hours, and service/technician configurations. Unknown legacy service durations conservatively reserve 120 min and the shared laser. Review exceptions.
- Use separate production Worker name, D1 UUID, secrets, verified email sender, and configuration from staging. Confirm free-tier limits and test production with synthetic appointments before changing domains.
- Use a planned maintenance window and rollback plan. Never allow old and new systems to accept bookings concurrently; that would bypass shared resource conflict checks across databases. If rolling back after new bookings were made, reconcile those appointments first.
- Do not suspend paid Render services or alter DNS until the replacement is verified and the transition is approved. No migration of customer data or DNS is included in this branch.
