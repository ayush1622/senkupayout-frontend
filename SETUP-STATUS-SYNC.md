# SenkuPayout — BytePayout status and fee synchronization

## What this update does

- The merchant API is authoritative. The provider statuses `pending`, `approved`, `rejected`, `expired` become `PENDING`, `SUCCEEDED` (shown as APPROVED), `REJECTED`, `EXPIRED` in SenkuPayout.
- On verified approval, the existing wallet ledger credits the saved deposit **once**. On rejection/expiry, no funds are credited.
- Checking is no longer permanently limited to the newest 4–10 rows. Requests rotate among pending transactions, including older deposits. Dashboard visits and an in-process timer run reconciliation; an optional **free scheduled HTTP call** covers Render sleeping.
- Local account fee settings remain independent of BytePayout provider fees. A $10 deposit with a local 15% account fee stores $1.50 local fee and $8.50 credited amount (once approved), whether BytePayout charges 13% or 14% on its side. A 17% account fee correctly credits $8.30. The rate is frozen on deposit creation; existing deposits are not repriced retroactively.
- No unknown provider payment is imported/credited. Matches require existing local `DEP-...` reference, provider deposit ID, account player_id, method and amount. Existing HMAC webhook verification remains in place.
- No new Prisma database columns or migration are required.

## Step A: Backup

1. Before any deployment, export a Neon backup or snapshot if available and preserve the current GitHub commits.
2. Make sure your live code is based on the previous SenkuPayout public links + Telegram setup. The ZIPs contain only files to replace; do not remove other files.

## Step B: Backend (PRIVATE GitHub repository)

1. Extract `SenkuPayout_Status_Sync_Backend_Update.zip`.
2. Open your PRIVATE `senkupayout-backend` repository; replace its files using their paths under `backend/`. Upload file contents, not the ZIP or an additional parent folder. Use github.dev (press `.` inside repository) if GitHub's browser uploader refuses to replace existing files.
3. Commit. Render > `senkupayout-api` > Manual Deploy > Deploy latest commit (if autodeploy did not occur).
4. Confirm Render shows `Live`; `https://senkupayout-api.onrender.com/api/health` should still return `ok:true`.
5. Do not change Neon, JWT or BytePayout secrets. Keep the existing webhook configured at `https://senkupayout-api.onrender.com/api/webhooks/bytepayout`.

## Step C: Frontend (PUBLIC GitHub repository)

1. Extract `SenkuPayout_Status_Sync_Frontend_Update.zip`.
2. In `ayush1622/senkupayout`, replace `js/portal.js` and `portal.html` only. Do not touch `js/config.js`, `pay.html`, `js/public-pay.js` or `CNAME`.
3. Commit and refresh `https://senkupayout.site/portal.html` with Ctrl+Shift+R after GitHub Pages deploys.
4. Open ADMIN > Transactions > `Check BytePayout payments`. The button now checks multiple short batches to cover older deposits. It reports checked / changed / failed counts.

## Step D: Ensure it keeps updating when Render is asleep (FREE and recommended)

The backend polls while its Render process is awake. On Render free services, the process can sleep, stopping that timer. Webhooks are intended to provide near-real-time updates, but an external scheduled check is a useful fallback.

1. In Windows Command Prompt, run:

   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

2. Copy the output privately. In Render `senkupayout-api` > Environment, add:

   DEPOSIT_SYNC_SECRET = <the generated 64-character hex value>

   Save and deploy. This is a new key; it is **not** JWT_SECRET or the BytePayout webhook secret.
3. Open https://cron-job.org (free service) and create a new job:

   - URL: https://senkupayout-api.onrender.com/api/internal/sync/deposits
   - Method: POST
   - Schedule: every 5 minutes
   - Custom request header: `x-senku-sync-secret` = your `DEPOSIT_SYNC_SECRET` value

   Do not put the secret in the URL, GitHub, public JS, query strings or screenshots.
4. Enable the job. A successful request returns HTTP 200 JSON with `ok: true` and reconciliation counters. HTTP 404 indicates wrong URL or wrong secret; HTTP 502/503 suggests API or provider issue. Free hosting cold starts and limits may delay requests.
5. An external scheduler is optional if reliable webhooks are configured and the backend remains continuously online, but is recommended for sleeping hosts.

## Step E: Diagnose a successful payment stuck as pending

- BytePayout Recent webhook deliveries showing `Pending / 0 attempt(s)` indicates BytePayout has not reported an HTTP delivery attempt yet. Confirm the webhook address is saved in BytePayout and that BytePayout dispatches it; ask their support if the queue remains stuck. Do not assume SenkuPayout received the event.
- Admin > Transactions: locate the exact `DEP-...` reference and confirm that same reference and method/amount appear in BytePayout. If you don't find it locally, it may have been created directly from BytePayout outside SenkuPayout; the system can't safely assign it to a user automatically.
- Click `Check BytePayout payments`. Check Render Logs for `BytePayout status check failed` without revealing tokens or credentials. Identity mismatch, expired token, rate limiting, or provider outage will prevent status updates.
- After one successful sync, the row should change to APPROVED, REJECTED or EXPIRED, as the authenticated BytePayout result dictates.
- For $10 with **15% local account fee**, the table should show Amount $10, Fee $1.50, Net $8.50; the available wallet increases by $8.50 only when confirmed.
- The status change cannot automatically credit a payment that has no matching local transaction.
- Do NOT create a manual admin credit just because a provider screenshot says approved; reconcile the matching reference to prevent duplicate credits.

## Costs / accounting caveat

The $1.50 displayed in SenkuPayout is the **site account fee**, not the net profit after BytePayout charges. The provider fee (which might be 13%, 14%, plus a fixed charge) is charged separately to the merchant balance. The admin 'Site fees before BytePayout costs' metric is gross site fee revenue and does not calculate actual profit after provider costs, reversals and agent commissions.

## Verification performed

- `npm test` inside the backend: 17 offline tests passed, including fee isolation, status mapping, fairness over 27 pending records, API request shaping, webhook-signature verification and public-link policies.
- All backend and frontend JS files passed `node --check`.
- This does **not** verify your live merchant credentials, Neon writes, actual BytePayout delivery, provider commission calculations, or Render deployment. Complete one controlled deposit and verify that a second status check cannot duplicate wallet credit.
