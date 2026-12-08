/**
 * `pnpm site:refresh [--dry-run]`: brings the public site of a demo database up to date with the
 * code. Adds the seeded pages it does not have, publishes a new version of seeded pages whose text or
 * search title changed, updates the seeded menus, and replaces the sample company, opening hours
 * and main domain. Pages, menus and settings that staff edited stay as they are; nothing is
 * deleted. One transaction; `--dry-run` rolls it back after printing. Refuses production and staging.
 * Uses DATABASE_URL_UNPOOLED or DATABASE_URL. Deploy afterwards, so cached pages are read again.
 */
import { config } from "dotenv";

config({ path: ["../../.env.local", "../../.env"], quiet: true });

const { createDbHandle } = await import("../src/client");
const { refreshSite, siteContentSeedAllowed } = await import("../src/seed/site");

class DryRun extends Error {}

const dryRun = process.argv.includes("--dry-run");
if (!siteContentSeedAllowed()) {
  console.error(`site:refresh refused: APP_ENV=${process.env.APP_ENV}`);
  process.exit(1);
}
const handle = await createDbHandle(undefined, process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL);
let code = 0;
try {
  await handle.db.transaction(async (tx) => {
    const result = await refreshSite(tx, new Date());
    console.log(JSON.stringify({ dryRun, ...result }, null, 2));
    if (dryRun) throw new DryRun();
  });
} catch (error) {
  if (!(error instanceof DryRun)) {
    // The message only: a driver error can carry the connection settings.
    console.error(`site:refresh: ${error instanceof Error ? error.message : "failed"}`);
    code = 1;
  }
}
await handle.close();
process.exit(code);
