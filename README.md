# CareSync — Booking and consultation API

This Express service powers CareSync, a specialist booking demo for Bangladesh. It manages accounts, appointment reservations, Stripe test payments and consultations. The Next.js client forwards requests under /api to this service.

[Live website](https://caresync-specialists.vercel.app) · [Client](https://github.com/fahad1420/caresync-client) · [Server](https://github.com/fahad1420/caresync-server) · [API health](https://caresync-specialists-api.onrender.com/api/health)

## Evaluator sign-in

[Open the login page](https://caresync-specialists.vercel.app/login). These shared accounts belong to the public assignment demo. Use fictional details and Stripe test cards only. Profiles, ratings and patient stories are fictional.

| Role | Email | Demo password |
| --- | --- | --- |
| admin | admin@caresync.com | `Admin@1234` |
| doctor | doctor@caresync.com | `Demo-135e86befa89c6d69c54` |
| patient | patient@caresync.com | `Demo-135e86befa89c6d69c54` |

- **Patient** — Find a specialist, save a profile, reserve a slot or cancel a pending visit. Paid receipts are under Payment history.
- **Doctor (Operator)** — Set availability, mark attendance, issue prescriptions and review monthly earnings.
- **Admin** — Check doctor applications, manage roles and departments, review support tickets and audit transactions.

For video, use separate browser profiles. Open the same confirmed online appointment on both sides. The doctor selects **Mark present and begin visit**, then both participants select **Join video**. Direct calls use STUN. Some networks require a TURN relay, which this demo does not include.

## Backend stack

Node.js, Express, TypeScript and the MongoDB driver. Authentication uses bcryptjs, jsonwebtoken, cookie-parser and google-auth-library. Zod, Helmet and express-rate-limit protect API requests. Stripe handles Checkout, Sharp processes images and PDFKit generates receipts.

## Local setup

Use Node.js 24 and npm. Clone both repositories into the same parent directory. Run the following in PowerShell from that directory.

```powershell
git clone https://github.com/fahad1420/caresync-server.git
git clone https://github.com/fahad1420/caresync-client.git
cd caresync-server
npm ci
Copy-Item .env.example .env
npm run build
```

In the server's `.env`, set `WEB=http://localhost:3000`, `API=http://localhost:4000` and `PORT=4000`. Generate a random `JWT_SECRET` of at least 32 characters. Choose local `ADMIN_PASSWORD` and `DEMO_PASSWORD` values with at least six characters including uppercase and lowercase letters. Use the emails above with those local passwords.

Run `npm run demo` in the server folder. It starts a disposable MongoDB replica set and seeds sample data. The first run can download MongoDB. In a second terminal, start in the parent folder.

```powershell
cd caresync-client
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). Set `API=http://localhost:4000` in the client environment. Restart Next.js after changing environment values.

## Configuration

For persistent local data use a dedicated MongoDB replica set, set `MONGO_URI` and run `npm run dev`. The demo command ignores that URI. Render builds with `npm ci --include=dev && npm run build` and starts with `npm start`. Set `WEB` and `API` to the exact HTTPS frontend and backend origins. Render expects an Atlas SRV URI for `caresync_submission_demo` and a stable private `GOOGLE_ALIAS_SECRET` of at least 32 characters.

| Service | Server variables |
| --- | --- |
| Google ID tokens | `GOOGLE_ID` matching the client |
| Gemini department guidance | `GEMINI_KEY`, `GEMINI_MODEL` |
| ImgBB profile photos | `IMGBB_KEY` |
| Stripe sandbox | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |

Checkout uses server-calculated BDT amounts. Only a verified payment confirms a booking. Register the test endpoint at `/api/stripe/webhook` with its own signing secret. [Stripe setup and database maintenance](OPERATIONS.md).

## CareSync Assistant

The chat endpoint requires consent and accepts up to five questions. It handles greetings and common emergency phrases locally. Gemini provides general guidance in English or Bengali. The server matches the suggested department to approved doctors and reads available slots and fees from MongoDB. Keep the Gemini key on the server.

## Assignment-10_CAT_0001

| Technical challenge | Implementation |
| --- | --- |
| MongoDB aggregation | `analytics.ts` groups appointments by month, sums verified revenue and averages doctor ratings. |
| Double booking | `slots.ts` rejects overlaps. `appointments.ts` reserves slots transactionally and releases cancelled or expired holds. |
| JWT authorization | `auth.ts` checks the signed session, account version, suspension and role. Route handlers check ownership. |
| Compound filtering | `catalog.ts` combines name, specialty, city, fee and visit mode before sorting and paging in MongoDB. |

The three optional features are persistent light and dark themes, downloadable PDF invoices and saved specialists.

## Tests

Run `npm run lint`, `npm run build` and `npm test` in each repository, server first. Tests use disposable data. The integration suite checks 12 simultaneous booking attempts, access control, analytics and signed Stripe fixtures. Real sandbox delivery needs a configured Stripe account.

[Desktop preview](https://github.com/fahad1420/caresync-client/blob/master/screenshots/home-1440.png) · [Mobile preview](https://github.com/fahad1420/caresync-client/blob/master/screenshots/home-375.png)

AI tools assisted with implementation, testing and documentation.
