import { checkDailyDigest, sendDailyDigest } from "../lib/digest";

const run = process.argv.includes("--check") ? checkDailyDigest : sendDailyDigest;
run().then((result) => {
  console.log("Daily digest", result);
  if ("failed" in result && result.failed > 0) process.exitCode = 1;
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
