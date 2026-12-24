"use client";

import { createClient } from "@nhost/nhost-js";

// SANAD's Nhost project. Values are public service coordinates, never secrets.
const subdomain = process.env.NEXT_PUBLIC_NHOST_SUBDOMAIN || "ayjmwnbhraxfkiujqlxk";
const region = process.env.NEXT_PUBLIC_NHOST_REGION || "eu-central-1";

export const nhost = createClient({ subdomain, region });

export function getNhostSession() {
  return nhost.getUserSession();
}

export async function signOutNhostSession() {
  const session = nhost.getUserSession();
  try {
    if (session?.refreshTokenId) {
      await nhost.auth.signOut({ refreshToken: session.refreshTokenId });
    }
  } finally {
    nhost.clearSession();
  }
}
