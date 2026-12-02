# SenkuPayout — optional payout QR images (Agent only)

## What changed
- AGENT > Player Cashout: optional recipient tag/payment QR image.
- AGENT > USDT Withdrawal: optional receiving wallet QR image.
- Server validates PNG/JPEG uploads and stores the QR as private bytes in Neon, atomically with the payout request and wallet hold.
- Render sends **one Telegram photo with payout details as its caption** when an image is attached, and the existing text-only alert when no image is attached.
- ADMIN > Payout Requests > View QR shows a private image preview; only ADMIN can access the image endpoint.
- Existing fees, roles, payouts, deposits, supplement forms, and webhook processing are unchanged.

## Deployment — IMPORTANT: backend first
1. Back up your Neon database and both GitHub repositories before uploading changes.
2. In your private backend GitHub repository, replace the files listed below with files from **SenkuPayout_Agent_QR_Backend_Update.zip**, keeping the `backend/` paths.
3. Commit, deploy the new backend revision to Render, and confirm it is **Live**. `npm run start:render` runs `npx prisma db push`, adding the `PayoutQr` table. Do NOT delete or reset your existing database.
4. In your public frontend GitHub repository, replace the files listed below with files from **SenkuPayout_Agent_QR_Frontend_Update.zip**.
5. Commit and check that GitHub Pages deploys. Refresh `https://senkupayout.site` with Ctrl+Shift+R. Keep your working `js/config.js` and `CNAME` file untouched.
6. Your existing `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` environment variables remain valid. No new Render secrets are needed.

## Backend files changed
- `backend/prisma/schema.prisma` — adds one private `PayoutQr` table and relation
- `backend/src/services/payout-qr.js` — validates and hashes uploaded image
- `backend/src/services/transactions.js` — saves the image with the payout request inside the balance-hold transaction
- `backend/src/services/telegram-alerts.js` — Telegram sendPhoto with payout details caption, retains text-only fallback when no QR
- `backend/src/routes/finance.js` — optional payload field and ADMIN-only private QR preview endpoint
- `backend/src/server.js` — JSON request limit increased from 1 MB to 3 MB so QR images fit
- `backend/tests/payout-qr.test.js` and `backend/tests/telegram-payout-qr.test.js`

## Frontend files changed
- `js/portal.js` — file picker, local image compression, preview/remove, optional QR submission, admin View QR
- `css/app.css` — QR picker and preview styling
- `portal.html` — browser cache refresh for JS and CSS

## Agent test (no transfer needed)
1. Log in as an AGENT (admin/users cannot request payouts).
2. Open Player Cashout, choose a method, fill amount and destination.
3. Select a PNG, JPG, or WebP recipient QR image; preview it. You can remove it before submitting.
4. Submit a request with sufficient wallet balance. The QR is optional: leave it blank to receive a text-only Telegram alert.
5. In the configured private Telegram admin chat, check that the alert includes the **actual image** and payout details (agent, method, amount, fee, destination, reference).
6. Sign in as ADMIN. Open Payout Requests > View QR, and verify it matches the entered destination.
7. For a dry run, **Reject** the request and verify held funds return to the agent. Do not mark it Paid without a real transfer.
8. If Telegram fails, the request remains saved and Admin can use **Retry alert**. The QR remains available in Neon for retry.

## Image behavior and privacy
- Client accepts PNG/JPG/WebP under 8 MB and resizes it locally before upload (usually PNG, JPEG if necessary).
- The server accepts only PNG or JPEG with a maximum of **1.5 MB decoded image data**. No third-party image hosting is required.
- Image bytes are saved privately in your Neon database and sent only to your configured Telegram admin chat; they are not embedded in transaction JSON or served by public URLs.
- Telegram receives a copy of any QR image the agent attaches. Only upload recipient payment QR images; NEVER private keys, wallet recovery phrases, login QR codes, passwords, or identity documents.
- Manual payout review continues unchanged. A QR image cannot trigger an automatic payout.

## Verification
- Six offline upload/Telegram tests and JavaScript syntax checks passed.
- These tests do NOT simulate your live Neon migration, private Telegram bot, or Render network. Verify on a harmless test request before processing a real payout.
