# CareSync server

Express and TypeScript service for specialist discovery, reservations, sandbox billing and role-based consultations.

## Submission status

[CareSync frontend](https://caresync-specialists.vercel.app) · [Client repository](https://github.com/fahad1420/caresync-client) · [Server repository](https://github.com/fahad1420/caresync-server)

CareSync is live on Vercel with Express on Render and a dedicated MongoDB Atlas demo database. Check [API health](https://caresync-specialists-api.onrender.com/api/health) before using database-backed workflows. Only synthetic data and Stripe test mode are supported. Use only the application accounts below. Never publish infrastructure secrets.

## Evaluator sign-in

[Open the live login page](https://caresync-specialists.vercel.app/login). These shared accounts are for the public, synthetic assignment database only. Anyone can change the demo data. Do not enter personal information or real payment details.

| Role | Email | Demo password |
| --- | --- | --- |
| admin | admin@caresync.com | `Admin@1234` |
| doctor | doctor@caresync.com | `Demo-135e86befa89c6d69c54` |
| patient | patient@caresync.com | `Demo-135e86befa89c6d69c54` |

Use separate browser profiles for the doctor and patient. For an online visit open the same verified booking, have the doctor mark the patient present, and choose **Join video** on both devices. The frontend uses Cloudflare STUN for network discovery. Restrictive networks may require TURN.

## Assignment workflows

- Patients can filter specialists, save profiles, book by time and visit mode, check test payments and download verified PDF receipts.
- Operators manage schedules and visits, record attendance and prescriptions, and review monthly activity, ratings and earnings.
- Administrators review applications, account access, departments, bookings, support tickets and Stripe transactions.
- Google sign-in, Gemini suggestions, ImgBB profile images and direct WebRTC visits require separate runtime configuration.

## Local setup

Use Node 24+ with npm. Run npm ci and copy .env.example to .env on the server and .env.local on the client. Keep the directories side by side as caresync-server and caresync-client. Run npm run build in the server first.

Set a random JWT_SECRET with at least 32 characters. Set ADMIN_PASSWORD to the assignment password supplied privately and choose a separate DEMO_PASSWORD. Run npm run demo from the server to start a disposable single-node replica set with synthetic fixtures. The first run downloads MongoDB. In a second terminal run npm run dev from the client and visit http://localhost:3000.

For persistent fixtures set MONGO_URI to a dedicated replica set database ending in _demo and run npm run seed then npm start. Never seed production. Existing passwords are preserved. Do not reseed an existing directory to add departments.

| Account | Environment variable |
|---|---|
| admin@caresync.com | ADMIN_PASSWORD |
| doctor@caresync.com | DEMO_PASSWORD |
| patient@caresync.com | DEMO_PASSWORD |

## Architecture and endpoints

Next App Router with Tailwind, React Query, Sonner, CSS motion with reduced-motion support, Lucide and Recharts forwards /api to Express. MongoDB transactions require a replica set. Use integer BDT and UTC timestamps. The interface displays Asia/Dhaka time. Authenticated requests use an HTTP-only sid cookie and POST requires the exact WEB origin except gateway callbacks.

| Method | Path under /api | Purpose |
|---|---|---|
| GET | doctors?department=Cardiology&city=Dhaka&min=500&max=1500&sort=fee&page=1 | Search, also supports search, mode, limit |
| GET | doctors/:id, departments, clinics | Directory and availability |
| POST | auth/register, auth/login, auth/google, logout | Account and session |
| GET | me, admin/overview, analytics/operator, analytics/admin | Identity and authorized reports |
| POST | contact, profile, application, avatar, admin/manage | Tickets, settings and moderation |
| GET or POST | appointments, slots, saved, consult/:id | Role-filtered lists and changes |
| POST | appointments/:id, pay/:id, stripe/webhook | Visit transitions, test Checkout and signed Stripe events |
| GET | payments, pdf/invoice/:id, pdf/notes/:id | Transactions and authorized documents |
| POST | chat | Send messages array with consent true |

## Verification

Run npm run lint and npm run build in each project. Run npm test in the server for isolated integration checks and npm test in the client after building both for browser checks. The browser suite uses Edge by default. Set BROWSER_CHANNEL to chrome for Chrome. Leave test ports 3310, 4410 and 4197 free. The client test builds into .next-test and starts two headless browser contexts using synthetic media.

Server test.ts exercises analytics.ts aggregation, slots.ts and appointments.ts transactional races, auth.ts role gates and catalog.ts compound pagination. Payment assertions use signed synthetic Stripe events. UI coverage is narrower than API coverage.

## Deployment

For an authorized synthetic deployment use Render with npm ci --include=dev followed by npm run build and npm start. Configure Atlas network access, WEB as the exact Vercel origin, API as the public Render origin and JWT_SECRET. Use Vercel's Next preset with API set before building. Avoid trailing slashes. Set GOOGLE_ID and NEXT_PUBLIC_GOOGLE_ID to the same web client ID and authorize the frontend origin. Keep IMGBB_KEY, GEMINI_KEY, GEMINI_MODEL, STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET on Render only. Register the sandbox webhook described below. Check /api/health after cold starts. Verify cookies and callbacks before sharing.

This is a demonstration. Do not use real patient information or credentials. Online visits support appointment-scoped WebRTC and text. Join after the doctor starts a verified online appointment. Closing the visit stops local media. Use a single backend instance for ephemeral signaling. Set NEXT_PUBLIC_STUN_URL to stun:stun.cloudflare.com:3478 at build time for the hosted demo. Host-only candidates may fail across networks. No TURN relay is bundled. The deployed system is for synthetic evaluation only. Real cross-network media quality and clinical suitability are unverified.

## Integration checks

For assignment hosting, create a separate empty Atlas database named caresync_submission_demo. Grant a dedicated database user readWrite only there. Keep existing local data separate. In the server directory fill an ignored .env.submission from .env.example with the new URI and seed settings. Check the database name before running npm run build, then node --env-file=.env.submission dist/verify-atlas.js and node --env-file=.env.submission dist/populate.js once before opening registration. The probe removes only its own temporary marker. Use separate credentials for any other deployment.

Use the free Render blueprint with the submission URI and exact HTTPS origins. Keep GOOGLE_ALIAS_SECRET stable and private (generated by the blueprint, minimum 32 random characters). This makes hosted Google logins use stable demo aliases without storing Google names, photos or email addresses. Use fictional data in forms. Configure only test Stripe keys and the signing secret for the hosted endpoint. Restrict Atlas to approved outbound addresses. The public deployment uses the linked Vercel origin and Render API. A cold start can delay the first response.

For the additional browser review run npm test in caresync-client first, then set REVIEW_ONLY=1 and run node test.mjs from that directory. This uses disposable fixtures and stubs the external map.

Vercel needs API at build time. After deployment run npm run verify:deployment -- https://caresync-specialists.vercel.app in the client for read-only public route and anonymous permission checks. Test authenticated workflows separately using synthetic data. Never share real credentials or medical records.
For local Atlas DNS TXT timeouts only, set MONGO_ATLAS_HOSTS to the comma-separated host:27017 entries from the Atlas standard connection string. Keep MONGO_URI in SRV format. This optional local fallback uses TLS and admin authentication. Refresh the host list after topology changes. Render uses SRV directly.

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

## Assignment verification guide

| Challenge | Implementation | Verification |
| --- | --- | --- |
| Analytics | analytics.ts groups doctor visits by month and sums verified BDT amounts | Compare the operator dashboard with verified invoices |
| Slot collisions | slots.ts and appointments.ts reject overlaps and reserve atomically | Server npm test sends 12 competing requests for one slot and expects one success |
| Access control | auth.ts verifies JWT, account version, suspension and role | Server tests cover expired tokens, 401, 403 and ownership |
| Specialist discovery | catalog.ts combines specialty, name, city, mode and fee bounds before sorting and paging | Test both visit modes and compare totals across pages |

The optional features are saved specialists, persistent light and dark themes, and PDF receipts. Use the patient account for favorites and receipts, the doctor for the queue and the administrator for payment audits. Never enter real medical data.

The extended client review covers 320, 375, 390, 768, 1024, 1440 and 1920 px. Camera access needs browser permission. Direct peer connections may fail on restrictive networks without TURN. A sleeping free backend can delay the first directory request.

[Desktop preview](https://github.com/fahad1420/caresync-client/blob/master/screenshots/home-1440.png) and [mobile preview](https://github.com/fahad1420/caresync-client/blob/master/screenshots/home-375.png).

### Reproducing the release checks

Run npm run lint, npm run build and npm test in each repository, server first. The server test uses disposable fixtures with signed Stripe events. Browser tests use an isolated build. A real hosted payment requires a separate Stripe **test** checkout and signed webhook. Verify that the test receipt includes patient, doctor, registration, time, transaction and BDT amount. Never use a real card.

The published site is an educational sandbox. Provider rotation and Atlas IP restrictions require owner verification. Google sign-in requires an interactive Google session. A local two-browser media test does not verify two physical networks.
