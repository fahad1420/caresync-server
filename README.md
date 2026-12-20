# CareSync server

Express and TypeScript service for specialist discovery, reservations, sandbox billing and role-based consultations.

## Local setup

Use Node 24+ with npm. Run npm ci and copy .env.example to .env in both repositories. Keep the directories side by side as caresync-server and caresync-client. Run npm run build in the server first.

Set a random JWT_SECRET with at least 32 characters. Set ADMIN_PASSWORD to the assignment password supplied privately and choose a separate DEMO_PASSWORD. Run npm run demo from the server to start a disposable single-node replica set with synthetic fixtures. The first run downloads MongoDB. In a second terminal run npm run dev from the client and visit http://localhost:3000.

For persistent fixtures set MONGO_URI to a dedicated replica set database ending in _demo and run npm run seed then npm start. Never seed production. Re-running preserves existing passwords.

| Account | Environment variable |
|---|---|
| admin@caresync.com | ADMIN_PASSWORD |
| doctor@caresync.com | DEMO_PASSWORD |
| patient@caresync.com | DEMO_PASSWORD |

## Architecture and endpoints

Next App Router with Tailwind, React Query, Sonner, Motion, Lucide and Recharts forwards /api to Express. MongoDB transactions require a replica set. Use integer BDT and UTC timestamps. The interface displays Asia/Dhaka time. Authenticated requests use an HTTP-only sid cookie and POST requires the exact WEB origin except gateway callbacks.

| Method | Path under /api | Purpose |
|---|---|---|
| GET | doctors?department=Cardiology&city=Dhaka&min=500&max=1500&sort=fee&page=1 | Search, also supports search, mode, limit |
| GET | doctors/:id, departments, clinics | Directory and availability |
| POST | auth/register, auth/login, auth/google, logout | Account and session |
| GET | me, admin/overview, analytics/operator, analytics/admin | Identity and authorized reports |
| POST | contact, profile, application, avatar, admin/manage | Tickets, settings and moderation |
| GET or POST | appointments, slots, saved, consult/:id | Role-filtered lists and changes |
| POST | appointments/:id, pay/:id, callback/:result | Visit transitions and SSLCommerz |
| GET | payments, pdf/invoice/:id, pdf/notes/:id | Transactions and authorized documents |
| POST | chat | Send messages array with consent true |

## Verification

Run npm run lint and npm run build in each project. Run npm test in the server for isolated integration checks and npm test in the client after building both for browser checks. The browser suite uses Edge by default. Set BROWSER_CHANNEL to chrome for Chrome. Leave test ports 3310, 4410 and 4197 free. The client test builds into .next-test and starts two headless browser contexts using synthetic media.

Server test.ts exercises analytics.ts aggregation, slots.ts and appointments.ts transactional races, auth.ts role gates and catalog.ts compound pagination. Payment assertions use synthetic gateway validation objects. UI coverage is narrower than API coverage.

## Deployment

Live URL and public repository links are unavailable. For an authorized synthetic deployment use Render with npm ci --include=dev followed by npm run build and npm start. Configure Atlas network access, WEB as the exact Vercel origin, API as the public Render origin and JWT_SECRET. Use Vercel's Next preset with API set before building. Avoid trailing slashes. Set GOOGLE_ID and NEXT_PUBLIC_GOOGLE_ID to the same web client ID and authorize the frontend origin. Keep IMGBB_KEY, GEMINI_KEY, GEMINI_MODEL, STORE_ID and STORE_PASS on Render only. Allow SSLCommerz callback routes for success, fail, cancel and ipn. Check /api/health after cold starts. Verify cookies and callbacks before sharing.

This is a demonstration. Do not use real patient information or credentials. Online visits support appointment-scoped WebRTC and text. Join after the doctor starts a verified online appointment. Closing the visit stops local media. Use a single backend instance for ephemeral signaling. NEXT_PUBLIC_STUN_URL optionally supplies a public STUN URL at build time. Host-only candidates may fail across networks. No TURN relay is bundled. Live provider behavior, deployment and regulatory readiness remain unverified.

## Integration checks

For assignment hosting use a dedicated Atlas SRV database named caresync_demo. Run npm run build then npm run verify:atlas in the server. The command checks a temporary marker across two database connections. Seed once before public registration. Store the seed passwords only in the ignored local environment. The Render blueprint requires an Atlas URI and HTTPS origins. Set optional provider variables separately in Render. No deployment occurs when running tests.

Vercel needs API at build time. After deployment run npm run verify:deployment -- https://YOUR-VERCEL-ORIGIN in the client for read-only public route and anonymous permission checks. Test authenticated workflows separately using synthetic data. Never share real credentials or medical records.
For local Atlas DNS TXT timeouts only, set MONGO_ATLAS_HOSTS to the comma-separated host:27017 entries from the Atlas standard connection string. Keep MONGO_URI in SRV format. This optional local fallback uses TLS and admin authentication. Refresh the host list after topology changes. Render uses SRV directly.
