import Stripe from "stripe";

// Read-only preflight. Never create an intent or Checkout session here.
const key = process.env.STRIPE_SECRET_KEY;
if (!key?.startsWith("sk_test_")) {
  console.error("Configure a Stripe sandbox secret key. No API call made.");
  process.exit(1);
}
try {
  const stripe = new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
  const account = await stripe.accounts.retrieve(null);
  if (!account.country) throw Error();
  const spec = await stripe.countrySpecs.retrieve(account.country);
  if (!spec.supported_payment_currencies.includes("bdt")) {
    console.error(
      "BDT is unavailable for this account country. No currency conversion attempted.",
    );
    process.exitCode = 1;
  } else {
    console.log(
      "Test key accepted. Country supports BDT. Confirm the actual fee and card eligibility with a sandbox Checkout.",
    );
    if (!process.env.STRIPE_WEBHOOK_SECRET?.startsWith("whsec_")) {
      console.error(
        "Signing secret missing. Configure the Stripe CLI listener or sandbox endpoint.",
      );
      process.exitCode = 1;
    } else
      console.log(
        "Signing secret present. A signed sandbox delivery is still required.",
      );
  }
} catch {
  console.error(
    "Could not verify Stripe test account country. Check connectivity and sandbox key permissions.",
  );
  process.exitCode = 1;
}
