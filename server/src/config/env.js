import dotenv from "dotenv";
dotenv.config();

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

// ---- Is this the live (production) app? ------------------------------------
// Production is detected without relying on any one variable, so a missing
// setting can never quietly switch the safety checks off:
//   * NODE_ENV=production, or
//   * Netlify's CONTEXT=production, or
//   * running on a host (Netlify Functions / AWS Lambda) whose CONTEXT is not a
//     known non-production context. Netlify does not always expose CONTEXT to
//     functions at runtime, so a hosted deploy with no CONTEXT is treated as
//     production (fail safe). Staging/preview deploys that should allow demo
//     behaviour must opt in explicitly (e.g. ALLOW_MOCK_PAYMENTS=true).
const NON_PRODUCTION_CONTEXTS = new Set(["deploy-preview", "branch-deploy", "dev"]);
const isHosted = !!(process.env.NETLIFY || process.env.LAMBDA_TASK_ROOT || process.env.AWS_LAMBDA_FUNCTION_NAME);
const deployContext = process.env.CONTEXT || "";
const isProduction =
  process.env.NODE_ENV === "production" ||
  deployContext === "production" ||
  (isHosted && !NON_PRODUCTION_CONTEXTS.has(deployContext));

// Placeholder secrets that live in this public repo. They must never sign
// tokens on a hosted deploy, or anyone could forge a login (including admin).
const KNOWN_PLACEHOLDER_SECRETS = new Set([
  "dev-only-change-me",
  "dev-only-change-me-to-a-long-random-string",
]);
const MIN_JWT_SECRET_LENGTH = 32;

function resolveJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!isProduction) return secret || "dev-only-change-me";
  if (!secret || secret.length < MIN_JWT_SECRET_LENGTH || KNOWN_PLACEHOLDER_SECRETS.has(secret)) {
    throw new Error(
      `Refusing to start: JWT_SECRET must be set to a random value of at least ${MIN_JWT_SECRET_LENGTH} characters ` +
        "in production (generate one with `openssl rand -hex 32`). The development default is public and cannot be used."
    );
  }
  return secret;
}

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction,
  deployContext,
  clientOrigin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
  databaseUrl: required("DATABASE_URL", "postgresql://mentora:mentora@localhost:5432/mentora"),
  jwtSecret: resolveJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  // On serverless platforms (Netlify Functions / AWS Lambda) the response body
  // is capped (~6 MB on Netlify). The full 100-recipe booklet PDF is ~11 MB, so
  // booklet downloads above this many recipes are declined there with a helpful
  // message; single-recipe and course PDFs stay well under the cap.
  isServerless: isHosted,
  maxBookletRecipesServerless: Number(process.env.MAX_BOOKLET_RECIPES_SERVERLESS || 20),
  // When no Stripe key is configured we fall back to a local mock so the
  // purchase flow is fully demonstrable without external credentials.
  get paymentsMockMode() {
    return !this.stripeSecretKey;
  },
  // Mock mode marks every purchase PAID without taking money. In production it
  // is refused unless the owner explicitly opts in with ALLOW_MOCK_PAYMENTS=true
  // (e.g. on a staging deploy that has no Stripe test keys).
  allowMockPayments: (process.env.ALLOW_MOCK_PAYMENTS || "").toLowerCase() === "true",
  get paymentsMockBlocked() {
    return this.paymentsMockMode && this.isProduction && !this.allowMockPayments;
  },
};

if (env.paymentsMockBlocked) {
  console.error(
    "[config] STRIPE_SECRET_KEY is not set in production: purchases will be refused. " +
      "Set STRIPE_SECRET_KEY (and STRIPE_WEBHOOK_SECRET), or ALLOW_MOCK_PAYMENTS=true on a non-live deploy."
  );
}
