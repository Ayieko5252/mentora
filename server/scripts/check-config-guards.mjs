// Self-contained checks for the production safety guards in src/config/env.js.
// Needs no database and no running server: each case imports the config module
// in a fresh Node process with a controlled environment.
//   node scripts/check-config-guards.mjs     (exits non-zero on failure)
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envModule = path.join(serverDir, "src", "config", "env.js");

// Strip anything that could leak in from the machine running the checks.
const SCRUB = [
  "NODE_ENV", "CONTEXT", "NETLIFY", "LAMBDA_TASK_ROOT", "AWS_LAMBDA_FUNCTION_NAME",
  "JWT_SECRET", "STRIPE_SECRET_KEY", "ALLOW_MOCK_PAYMENTS",
];
const STRONG = "x".repeat(40);

function load(vars) {
  const childEnv = { ...process.env };
  for (const k of SCRUB) delete childEnv[k];
  Object.assign(childEnv, vars);
  const code = `import(${JSON.stringify(envModule)}).then(({ env }) => {
    process.stdout.write(JSON.stringify({ isProduction: env.isProduction, mockBlocked: env.paymentsMockBlocked }));
  });`;
  // cwd is a directory with no .env file so dotenv adds nothing.
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    env: childEnv, cwd: path.join(serverDir, "scripts"), encoding: "utf8",
  });
  if (r.status !== 0) return { started: false, stderr: r.stderr };
  return { started: true, ...JSON.parse(r.stdout) };
}

const cases = [
  ["local dev starts with no secret", {}, (r) => r.started && !r.isProduction && !r.mockBlocked],
  ["NODE_ENV=production without JWT_SECRET refuses", { NODE_ENV: "production" }, (r) => !r.started],
  ["Netlify production with short JWT_SECRET refuses", { NETLIFY: "true", CONTEXT: "production", JWT_SECRET: "short" }, (r) => !r.started],
  ["placeholder JWT_SECRET refuses in production", { NODE_ENV: "production", JWT_SECRET: "dev-only-change-me-to-a-long-random-string" }, (r) => !r.started],
  ["hosted with no CONTEXT counts as production", { AWS_LAMBDA_FUNCTION_NAME: "api" }, (r) => !r.started],
  ["production with strong secret starts", { NODE_ENV: "production", JWT_SECRET: STRONG, STRIPE_SECRET_KEY: "sk_test_x" }, (r) => r.started && r.isProduction && !r.mockBlocked],
  ["production without Stripe key blocks mock payments", { NODE_ENV: "production", JWT_SECRET: STRONG }, (r) => r.started && r.mockBlocked],
  ["ALLOW_MOCK_PAYMENTS=true opts back in", { NODE_ENV: "production", JWT_SECRET: STRONG, ALLOW_MOCK_PAYMENTS: "true" }, (r) => r.started && !r.mockBlocked],
  ["Netlify deploy preview is not production", { NETLIFY: "true", CONTEXT: "deploy-preview" }, (r) => r.started && !r.isProduction],
];

let failed = 0;
for (const [name, vars, expect] of cases) {
  const r = load(vars);
  const ok = expect(r);
  if (!ok) failed++;
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}`);
  if (!ok && r.stderr) console.log(r.stderr.split("\n").slice(0, 5).join("\n"));
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll config guard checks passed");
process.exit(failed ? 1 : 0);
