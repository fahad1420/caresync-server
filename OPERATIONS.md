# CareSync server operations

## Stripe Checkout in test mode

CareSync redirects patients to Stripe-hosted Checkout. No publishable key, Stripe.js, client-side amount or card data is required. Use a separate sandbox with synthetic data. Never activate live payments.

1. In the [Stripe Dashboard](https://dashboard.stripe.com/test/apikeys) select your sandbox or test mode and open API keys. Save the secret starting with `sk_test_` as `STRIPE_SECRET_KEY` in the server's ignored .env. The app rejects live keys. Do not paste keys into chat, source files, frontend variables or screenshots.
2. [Install the official Stripe CLI](https://docs.stripe.com/stripe-cli/install). Run `stripe login` and authorize the same sandbox. Keep this command running in a separate terminal.

```powershell
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired,payment_intent.payment_failed,payment_intent.canceled --forward-to http://localhost:4000/api/stripe/webhook
```

3. Set server `STRIPE_WEBHOOK_SECRET` to the listener's signing secret starting with `whsec_`. Set WEB=http://localhost:3000. Run `npm run build`, `npm run verify:stripe`, then restart the server with `npm start`. This checks the account country and BDT support without creating a charge. Use the persistent database only for authorized demo visits. For disposable testing use `npm run demo` instead. Restart Next with a fresh build.
4. Sign in as a patient, reserve an available slot, and finish within ten minutes. Use [Stripe test cards](https://docs.stripe.com/testing) only. Try 4242 4242 4242 4242 with a future expiry and a test CVC for success or 4000 0000 0000 0002 for a decline. The CLI must receive an actual booking's event. Generic CLI fixtures lack the appointment reference.
5. Check webhook 200, one confirmed appointment, verified receipt, doctor earnings and admin event history. Retry a declined attempt in the same session. Returning from Stripe preserves the hold until the patient explicitly confirms cancellation or the hold expires. Confirm release and retry using a different test slot.
6. For hosted testing register the six snapshot events above at `https://YOUR-RENDER-HOST/api/stripe/webhook` in the sandbox. Match the installed SDK API version and use the endpoint's own signing secret on Render. The local CLI signing secret belongs only on localhost. Do not put Stripe credentials in Vercel.

### Payment invariants

POST /api/pay/:id accepts an empty object from the owning patient. The server checks the appointment, hold, verified doctor, fee and currency. Existing whole BDT values stay unchanged. Stripe receives integer minor units (700 BDT becomes 70000). [Currency support and minimums](https://docs.stripe.com/currencies) depend on account country and settlement currency. No fallback conversion is performed.

Checkout uses one idempotency key per booking. A signed, test-mode, paid Checkout event with matching session, appointment, currency and amount is required for settlement. GET /api/payments/:id returns the patient's authoritative status. GET /api/admin/stripe-events/:id gives administrators the event trail. Browser return URLs never authorize payment. Declines can be retried. CareSync's ten-minute hold is shorter than Stripe's native minimum expiry, so the server requests session expiration on release and retries on the 30-second sweep. A late payment is flagged Reconciliation for manual review and excluded from earnings. The service must be awake for timely cleanup. Historical receipts remain available.

The server integration suite uses mocked Checkout transport and Stripe SDK signatures with synthetic secrets. The client suite verifies that a forged success return cannot produce a receipt. Neither suite performs a real payment or establishes sandbox account eligibility.


## Existing directory migration

Run npm run build then npm run migrate:departments from the server directory against an existing CareSync demo replica set configured in .env. The command accepts only caresync_demo and caresync_submission_demo. It adds missing Orthopedics and General Medicine in a transaction, checks existing documents for equality and reports counts. Running again should insert nothing. It creates no clinicians, slots or logins. Use the fresh seed instructions for an empty submission database.

## Demo availability

After building, run node --env-file=.env.submission dist/extend-demo-slots.js for a dry run against caresync_submission_demo. Append --apply to add missing half-hour online and clinic slots through the next twelve weeks for the eight seeded clinicians. The command skips overlapping times, checks existing records inside the transaction and never runs automatically. Recheck availability if evaluation is delayed.
