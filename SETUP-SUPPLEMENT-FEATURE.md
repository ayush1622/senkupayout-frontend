# SenkuPayout — Deposit Supplement (Manual Match) Update

This update adds customer-submitted supplement details for Chime, PayPal and Venmo deposits, in both the authenticated dashboard and public payment link. It also adds an Admin > Supplements review screen.

**Important:** A supplement submission is only a report by the sender. It is NOT proof of payment and never credits an account automatically. An admin must independently verify actual receipt and the unique transfer ID before using the manual-credit action. The provider's existing normal webhook/status confirmation continues to work unchanged.

## Install in the correct order

1. Back up Neon and both GitHub repositories. Do not delete your live `.env`, `js/config.js`, or `CNAME`.
2. Extract **SenkuPayout_Supplement_Backend_Update.zip**. In your PRIVATE backend GitHub repo, replace files under `backend/` at their exact paths. Include `backend/prisma/schema.prisma` and the new `backend/src/services/*` files. Commit.
3. Render > `senkupayout-api` > Manual Deploy > Deploy latest commit. The existing `npm run start:render` script runs `prisma db push`, adding the `DepositSupplement` table and `SupplementStatus` enum. **Do not run `prisma migrate reset` or erase any existing transactions.** Check logs for successful migration and start.
4. Extract **SenkuPayout_Supplement_Frontend_Update.zip**. In your PUBLIC frontend GitHub repository, update the exact paths in the ZIP: `js/portal.js`, `js/public-pay.js`, `css/public-pay.css`, `portal.html` and `pay.html`. Commit. Keep `js/config.js` and `CNAME` untouched.
5. Visit `https://senkupayout.site` and refresh with Ctrl+Shift+R. Open the **Deposit** page (agent or user), or open a public payment link in incognito.

## Customer workflow

1. Create a Chime, PayPal or Venmo checkout from a supported amount (such as $10). The provider amount rules are unchanged; this update does not enable arbitrary checkout amounts through the API.
2. If a payer has actually sent a different amount to the assigned tag or email, click **Submit supplement** (on the current checkout, the public checkout tracking page, or logged-in Transactions table). The button remains available if the original checkout is expired or rejected.
3. Enter **First name** and **Last name** (required), **Collection tag/email** and **Amount actually sent** (optional). Submit. The status becomes **Submitted for review**. No balance changes yet.

## Admin workflow

1. Log in as ADMIN and open the new **Supplements** tab.
2. Locate the submitted claim. Verify actual payment receipt in your merchant dashboard or transaction records. Check the sender, original deposit reference, actual received amount, assigned destination, and unique provider-side transfer ID. Never rely only on the payer's entries.
3. If receipt cannot be verified, choose **Reject** and enter a reason. A rejected report may be resubmitted with corrected details.
4. If independently verified, choose **Review**, enter the actual received amount and the unique external transfer ID, check the verification acknowledgment, and click **Verified — Credit actual amount**.
5. The original SenkuPayout deposit is marked `SUCCEEDED` at the VERIFIED ACTUAL RECEIVED amount (not necessarily the originally requested amount). The configured SenkuPayout fee snapshot is deducted, with agent commission calculated using the existing fee split. Manual settlement and the associated review evidence are recorded; repeated approvals cannot credit the same transaction twice. A second use of the same external payment ID in a supplement is blocked.

Example: Checkout requested $10, received $5, account fee 15%. Admin verifies the $5 payment with an actual external transfer reference; the deposit is recorded as **$5**, fee **$0.75**, wallet credit **$4.25**. Without admin verification the wallet remains unchanged.

## Important limitations and safety

- This change does **not** create $5 provider checkouts when the API only permits $10 or other fixed values.
- The provider may not accept a different amount on a given tag; do not promise that all transfers are recoverable. Confirm provider support and actual receipt before authorizing a credit.
- A supplement is available only for Chime, PayPal and Venmo; existing automatic payment confirmations remain in use whenever they are returned by the API.
- Admin manual verification intentionally overrides an `EXPIRED` or `REJECTED` local checkout only after actual receipt has been independently verified. The original amount and verified amount are recorded in transaction metadata for auditing.
- Never enter your provider API token, Telegram token, or passwords into these forms.
- This package passed JavaScript syntax checks and two offline policy tests. A live Neon migration and end-to-end wallet-credit/commission test with the deployed service are still required. Start with a harmless uncredited claim, verify its admin appearance, then reject it. Do not test credit with an invented payment.
