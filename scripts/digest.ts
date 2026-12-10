import { sendDailyDigest } from "../lib/digest";

sendDailyDigest().then((result) => {
  console.log("Daily digest", result);
  if (result.failed > 0) process.exitCode = 1;
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
