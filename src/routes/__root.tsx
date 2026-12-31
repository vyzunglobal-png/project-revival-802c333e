import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { VyzunProvider, useVyzun } from "@/lib/vyzun-store";
import { Splash } from "@/components/vyzun/Splash";
import { Onboarding } from "@/components/vyzun/Onboarding";
import { BottomNav } from "@/components/vyzun/BottomNav";
import { isChunkLoadError, recoverChunkLoad } from "@/lib/chunk-recovery";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { LiveNotifications } from "@/components/vyzun/NotificationsSheet";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { attachLocalCachePersistence } from "@/lib/local-cache";
import { AppFooter } from "@/components/vyzun/AppFooter";
import { SupportHost } from "@/components/vyzun/SupportHost";
import { toast } from "sonner";
import { useIdentityChange } from "@/hooks/use-auth-session";
import { AuthSessionProvider } from "@lovable.dev/lovable-auth-js";
import { loadSession } from "@/integrations/auth/session";
import { lovable } from "@/integrations/lovable-client";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    if (recoverChunkLoad(error, window.sessionStorage, () => window.location.reload())) return;
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              if (isChunkLoadError(error)) { window.location.reload(); return; }
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </Button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  headers: () => ({ "Cache-Control": "private, no-store" }),
  beforeLoad: async () => ({ session: await loadSession() }),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
      },
      { title: "VYZUN — Watch. Create. Vibe. Earn." },
      {
        name: "description",
        content:
          "VYZUN is an AI aura scanner, anonymous secrets platform, vertical reels feed and real-money creator economy in one premium app.",
      },
      { name: "author", content: "VYZUN" },
      { property: "og:title", content: "VYZUN — Watch. Create. Vibe. Earn." },
      {
        property: "og:description",
        content: "AI Scanner, Aura Cards, Secrets, Reels and a real-money creator economy.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#070711" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "icon", type: "image/x-icon", href: "/favicon.ico", sizes: "any" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=DM+Sans:wght@400;500;600&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient, session } = Route.useRouteContext();

  useEffect(() => attachLocalCachePersistence(queryClient), [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthSessionProvider client={lovable.auth} session={session}>
        <IdentityWatcher queryClient={queryClient} />
        <VyzunProvider>
          <VyzunShell>
            {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
            <Outlet />
          </VyzunShell>
          <SupportHost />
        </VyzunProvider>
      </AuthSessionProvider>
    </QueryClientProvider>
  );
}

/** A new person signing in, or signing out, reloads what the pages show. */
function IdentityWatcher({ queryClient }: { queryClient: QueryClient }) {
  const router = useRouter();
  useIdentityChange((signedIn) => {
    void router.invalidate();
    if (signedIn) void queryClient.invalidateQueries();
    else queryClient.clear();
  });
  return null;
}

const PUBLIC_LEGAL_PATHS = ["/privacy", "/terms", "/pricing", "/refund"];
function VyzunShell({ children }: { children: ReactNode }) {
  const { state } = useVyzun();
  const { session } = useVyzunSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isLegal = PUBLIC_LEGAL_PATHS.includes(pathname);
  const [splashDone, setSplashDone] = useState(false);
  const onSplashDone = useCallback(() => setSplashDone(true), []);

  // A sign-in that did not complete returns here with an error; onboarding shows its own message.
  useEffect(() => {
    if (!state.hydrated || !state.onboarded) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.get("error")) return;
    const detail = params.get("error_description");
    toast.error(detail ? `Sign-in didn't complete. ${detail}` : "Sign-in didn't complete. Please try again.");
    window.history.replaceState(null, "", window.location.pathname);
  }, [state.hydrated, state.onboarded]);

  // App data loads in parallel with the splash; nothing here blocks children.
  if (!state.hydrated || !splashDone) {
    return (
      <>
        <div className="pointer-events-none invisible">{children}</div>
        <Splash onDone={onSplashDone} />
      </>
    );
  }

  if (isLegal) return <>{children}</>;
  if (!state.onboarded) return <><Onboarding /><AppFooter /></>;

  return (
    <div className="vyzun-app min-h-dvh">
      {children}
      <BottomNav />
      <LiveNotifications uid={session?.user.id} />
      <Toaster position="top-center" />
    </div>
  );
}
