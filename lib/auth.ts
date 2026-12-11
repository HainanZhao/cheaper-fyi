import type { NextAuthOptions } from "next-auth";
import { getServerSession } from "next-auth";
import GoogleProvider from "next-auth/providers/google";

export function authConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "1" && process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.NEXTAUTH_SECRET);
}

// JWT sessions: nothing stored server-side. A signed-in user is linked to alerts by their Google email.
export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    }),
  ],
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 30 },
  pages: { signIn: "/account", error: "/account" },
  callbacks: {
    // Alerts are keyed by email, so only accept addresses Google has verified.
    signIn({ account, profile }) {
      const p = profile as { email?: string; email_verified?: boolean } | undefined;
      return account?.provider === "google" && p?.email_verified === true && Boolean(p.email);
    },
  },
};

export async function signedInEmail(): Promise<string | null> {
  if (!authConfigured()) return null;
  const session = await getServerSession(authOptions);
  return session?.user?.email?.trim().toLowerCase() ?? null;
}
