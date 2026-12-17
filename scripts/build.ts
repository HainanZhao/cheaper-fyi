import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";
import { prepareCatalogue } from "../lib/build-catalogue";
import { downloadSnapshot } from "../lib/catalogue";
import { loadLiveItems } from "../lib/data";
import { objectStore } from "../lib/object-store";

async function build() {
  loadEnvConfig(process.cwd());
  const { DATABASE_URL, VERCEL_ENV } = process.env;
  const env = { ...process.env };
  if (DATABASE_URL || objectStore()) {
    const file = resolve(".next/cache/cheaper/catalogue.json.gz");
    await prepareCatalogue(file, downloadSnapshot, async () => ({ savedAt: Date.now(), items: await loadLiveItems() }));
    env.BUILD_CATALOGUE_FILE = file;
  } else if (VERCEL_ENV === "production") {
    throw new Error("Production requires published prices or DATABASE_URL. Refusing to publish sample prices.");
  }

  // Only the build subprocess receives this path. ISR and the scanner read live prices.
  const result = spawnSync(process.execPath, [require.resolve("next/dist/bin/next"), "build", ...process.argv.slice(2)], {
    stdio: "inherit", env,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

build().catch(error => {
  console.error(error instanceof Error ? error.message : "Catalogue preparation failed");
  process.exitCode = 1;
});
