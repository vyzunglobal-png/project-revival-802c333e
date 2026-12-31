import type { ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";

/**
 * Opens someone's profile at once. `before` runs first (close a sheet, pin the current post in the address)
 * so the Back button returns to where the person was.
 */
export function ProfileLink({ username, before, className, children, label }: { username: string; before?: (() => void | Promise<void>) | undefined; className?: string | undefined; children: ReactNode; label?: string | undefined }) {
  const navigate = useNavigate();
  return (
    <Link to="/profile" search={{ u: username }} aria-label={label} className={className}
      onClick={event => {
        if (!before) return;
        event.preventDefault();
        void (async () => { await before(); await navigate({ to: "/profile", search: { u: username } }); })();
      }}>
      {children}
    </Link>
  );
}
