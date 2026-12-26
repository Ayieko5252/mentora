// Safety guard shared by the seed / reseed scripts.
//
// These scripts delete data. A single `npm run seed` with the production
// DATABASE_URL in .env would wipe every user and purchase, and the demo
// accounts' passwords are public. So:
//   * On anything that looks like production (NODE_ENV=production, Netlify
//     CONTEXT=production, running on Netlify, or a DATABASE_URL that is not a
//     local database) the scripts refuse to run unless ALLOW_SEED=true.
//   * Wiping existing data always needs ALLOW_SEED=true, even locally.
//   * Demo users are only created by default against a local database.
//
// Run directly (`node prisma/seed-guard.js`) to check before a destructive
// command such as `prisma migrate reset`; that mode always needs ALLOW_SEED=true.
import "dotenv/config";
import { fileURLToPath } from "node:url";

const LOCAL_DB_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "db", "host.docker.internal"]);

export const allowSeed = (process.env.ALLOW_SEED || "").toLowerCase() === "true";

function databaseHost() {
  const url = process.env.DATABASE_URL || "";
  if (!url) return "localhost"; // falls back to the local default in env.js
  try {
    return new URL(url).hostname;
  } catch {
    return "(unparseable)";
  }
}

export function productionReasons() {
  const reasons = [];
  if (process.env.NODE_ENV === "production") reasons.push("NODE_ENV=production");
  if (process.env.CONTEXT === "production") reasons.push("CONTEXT=production");
  if (process.env.NETLIFY) reasons.push("running on Netlify");
  const host = databaseHost();
  if (!LOCAL_DB_HOSTS.has(host)) reasons.push(`DATABASE_URL points at a non-local host (${host})`);
  return reasons;
}

export const looksLikeProduction = productionReasons().length > 0;

// Call at the top of every seed script.
export function assertSeedAllowed(scriptName) {
  const reasons = productionReasons();
  if (reasons.length && !allowSeed) {
    throw new Error(
      `${scriptName}: refusing to run because this looks like a production database (${reasons.join("; ")}). ` +
        "Seed scripts delete data. If you really mean to seed this database (e.g. staging), " +
        "take a backup first and re-run with ALLOW_SEED=true."
    );
  }
}

// Call before deleting existing rows. `hasData` says whether anything is there.
export function assertWipeAllowed(scriptName, hasData) {
  if (hasData && !allowSeed) {
    throw new Error(
      `${scriptName}: the database already has data and this script would delete it. ` +
        "Re-run with ALLOW_SEED=true if you want that (take a backup first if it matters)."
    );
  }
}

// CLI mode: guard a destructive command, e.g.
//   node prisma/seed-guard.js && prisma migrate reset --force
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    assertSeedAllowed("seed-guard");
    assertWipeAllowed("seed-guard", true);
    console.log("seed-guard: ALLOW_SEED=true set, continuing.");
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
