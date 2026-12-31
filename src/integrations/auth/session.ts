// Created by the Lovable Auth integration.
import type { ClientSession } from "@lovable.dev/lovable-auth-js";
import * as lovableAuth from "@lovable.dev/lovable-auth-js";
import { createIsomorphicFn } from "@tanstack/react-start";
import { lovable as client } from "@/integrations/lovable-client";

// Returns getClientSession, never getSession: route results are rendered into
// the page, and getSession holds the session token.
const readSession = createIsomorphicFn()
  .server(async (): Promise<ClientSession | null> => {
    const { getRequest, setResponseHeader } = await import("@tanstack/react-start/server");
    const { lovable } = await import("@/integrations/lovable.server");
    setResponseHeader("Cache-Control", "private, no-store");
    const request = getRequest();
    return request ? lovable.auth.getClientSession({ request }) : null;
  })
  .client(async (): Promise<ClientSession | null> => {
    const loadClientSession = (
      lovableAuth as {
        loadClientSession?: (authClient: typeof client.auth) => Promise<ClientSession | null>;
      }
    ).loadClientSession;
    if (loadClientSession) return loadClientSession(client.auth);
    const { data } = await client.auth.getSession();
    if (!data) return null;
    const { token: _token, ...session } = data.session;
    return { user: data.user, session };
  });

// The root route's beforeLoad reads the session with this. A failed server read
// falls back to signed out so public pages still render; on SDK 1.37.0 or newer,
// browser reads keep an unexpired confirmed session through a network or server failure.
export async function loadSession(): Promise<ClientSession | null> {
  try {
    return await readSession();
  } catch (error) {
    console.error("Failed to load the session", error);
    return null;
  }
}
