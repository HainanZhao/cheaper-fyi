import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";
import { prepareCatalogue } from "../lib/build-catalogue";
import { loadItems } from "../lib/data";

async function build() {
  loadEnvConfig(process.cwd());
  const { DATABASE_URL, VERCEL_ENV } = process.env;
  const env = { ...process.env };
  if (DATABASE_URL) {
    env.BUILD_CATALOGUE_FILE = await prepareCatalogue(
      resolve(".next/cache/cheaper"), `${VERCEL_ENV ?? "local"}:${DATABASE_URL}`, loadItems,
    );
  } else if (VERCEL_ENV === "production") {
    throw new Error("Production requires DATABASE_URL. Refusing to publish sample prices.");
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
