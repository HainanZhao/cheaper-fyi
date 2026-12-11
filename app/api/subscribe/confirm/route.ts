import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { hasDb } from "../../../../lib/db";
import { confirmSignup } from "../../../../lib/subscribers";

/** POST from the /subscribe/confirm button. */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const token = form?.get("token");
  const url = new URL(req.url);
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !hasDb()) {
    return NextResponse.redirect(new URL("/subscribe/confirm?expired=1", url), 303);
  }
  const ok = await confirmSignup(createHash("sha256").update(token).digest("hex"));
  return NextResponse.redirect(new URL(ok ? "/subscribe/confirm?done=1" : "/subscribe/confirm?expired=1", url), 303);
}
