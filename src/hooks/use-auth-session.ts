import { useEffect, useRef } from "react";
import { lovable } from "@/integrations/lovable-client";

/** The signed-in person as sign-in reports them. Only `id` is always present. */
export function useAuthSession() {
  const { data, isPending } = lovable.auth.useSession();
  const user = data?.user;
  return {
    userId: user?.id ?? null,
    email: user?.email ?? null,
    name: user?.name ?? null,
    // A missing session only counts once the browser has confirmed it.
    ready: !!user || !isPending,
  };
}

/** Runs when a different person signs in, or the current one signs out. */
export function useIdentityChange(listener: (signedIn: boolean) => void) {
  const { userId, ready } = useAuthSession();
  const before = useRef<string | null | undefined>(undefined);
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => {
    if (!ready) return;
    const previous = before.current;
    before.current = userId;
    if (previous !== undefined && previous !== userId) latest.current(userId !== null);
  }, [userId, ready]);
}
