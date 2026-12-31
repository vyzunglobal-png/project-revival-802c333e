import type { QueryClient } from "@tanstack/react-query";
import { lovable } from "@/integrations/lovable-client";

/** Drops this person's cached data, then ends the session, so nothing leaks to the next account. */
export function signOutOfVyzun(cache: QueryClient) {
  // Sign-out starts first, inside the tap, so the browser allows its window.
  const result = lovable.auth.signOut();
  void cache.cancelQueries().then(() => cache.clear());
  return result;
}

/** The signed-in person's access token for Lovable Cloud, for requests that cannot go through the data client. */
export async function accessToken(): Promise<string | null> {
  const { getCloudAccessToken } = await import("@/integrations/supabase/auth-factory");
  return getCloudAccessToken();
}
