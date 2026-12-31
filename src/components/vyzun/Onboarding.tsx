import { toast } from "sonner";
import { Link, useRouter } from "@tanstack/react-router";
import { SignInButton, SignUpButton } from "@lovable.dev/lovable-auth-js";
import { lovable } from "@/integrations/lovable-client";
import { useEffect, useMemo, useState } from "react";
import { Check, Globe, LogIn, Mail, Moon, Search, Sun, User } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { LANGUAGES, useT, useVyzun, type ThemeName } from "@/lib/vyzun-store";
import { supabase } from "@/integrations/supabase/client";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { claimProfile, ensureProfile } from "@/lib/vyzun-account.functions";
import { Logo, Wordmark } from "./Logo";
import { cn } from "@/lib/utils";

type Step = "theme" | "language" | "auth" | "profile";

export function Onboarding() {
  const { state, update } = useVyzun();
  const t = useT();
  const claim = useServerFn(claimProfile);
  // Guests who choose "Sign in" from Settings come straight back to the sign-in step.
  const [step, setStep] = useState<Step>(state.profile.authMode === "guest" ? "auth" : "theme");
  const [query, setQuery] = useState("");
  const [username, setUsername] = useState("");
  const { session } = useVyzunSession();
  const userId = session?.user.id;
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const [authError, setAuthError] = useState<string | null>(null);
  // Every sign-in problem also shows as a friendly toast so it is never missed below the fold.
  useEffect(() => { if (authError) toast.error(authError); }, [authError]);

  const langs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? LANGUAGES.filter((l) => l.label.toLowerCase().includes(q) || l.code.includes(q)) : LANGUAGES;
  }, [query]);

  function pickTheme(theme: ThemeName) {
    update({ theme });
    setStep("language");
  }

  function continueAsGuest() {
    update((s) => ({ profile: { ...s.profile, authMode: "guest" } }));
    setStep("profile");
  }

  // Coming back from Google or an email link: skip straight to the sign-in step, or show why it failed.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error")) {
      const detail = params.get("error_description");
      setStep("auth");
      setAuthError(detail ? `Sign-in didn't complete. ${detail}` : "Sign-in didn't complete. Please try again.");
      window.history.replaceState(null, "", window.location.pathname);
    } else if (params.get("welcome")) {
      setStep("auth");
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // A returning or freshly signed-in person must not get stranded on the sign-in screen.
  // Returning users keep their existing username.
  useEffect(() => {
    if (step !== "auth" || !userId) return;
    let alive = true;
    void (async () => {
      const read = () => supabase.from("profiles").select("username,display_name").eq("id", userId).maybeSingle();
      let { data: existing } = await read();
      if (!existing) { await ensureProfile(); ({ data: existing } = await read()); }
      if (!alive || !existing) return;
      const found = existing;
      update(s => ({ onboarded: true, profile: { ...s.profile, username: found.username, displayName: found.display_name, authMode: "email" } }));
    })();
    return () => { alive = false; };
  }, [step, userId, update]);

  async function saveProfile() {
    const handle = (username || "vyzuner").replace(/[^a-z0-9_.]/gi, "").toLowerCase() || "vyzuner";

    if (userId) {
      setBusy(true);
      const res = await claim({
        data: {
          username: handle,
          displayName: handle,
          language: state.language,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      });
      setBusy(false);
      if (!res.ok) {
        setAuthError(
          res.error === "username_taken" ? "That username is taken." : "Couldn't save your profile.",
        );
        return;
      }
    }

    update((s) => ({
      onboarded: true,
      profile: { ...s.profile, username: handle, displayName: handle },
    }));
  }

  return (
    <div className="min-h-screen px-6 pb-16 pt-14">
      <header className="flex items-center gap-3">
        <Logo className="h-11 w-11" />
        <div>
          <Wordmark className="text-2xl" />
          <p className="text-xs text-muted-foreground">{t("onboarding.tagline")}</p>
        </div>
      </header>

      <div className="mx-auto mt-10 max-w-md">
        {step === "theme" && (
          <section className="anim-rise">
            <h1 className="text-2xl font-semibold">{t("onboarding.chooseTheme")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("onboarding.changeLater")}</p>
            <div className="mt-6 grid gap-4">
              <button onClick={() => pickTheme("dark-neon")} className="glass-card tap active:tap-active p-5 text-left">
                <Moon className="mb-3 h-6 w-6 text-cyan" />
                <p className="font-display text-lg font-semibold">🌙 Dark Neon</p>
                <p className="text-sm text-muted-foreground">Obsidian glass, cyan → purple → pink glow.</p>
              </button>
              <button onClick={() => pickTheme("light-glass")} className="glass-card tap active:tap-active p-5 text-left">
                <Sun className="mb-3 h-6 w-6 text-magenta" />
                <p className="font-display text-lg font-semibold">☀️ Light Glass</p>
                <p className="text-sm text-muted-foreground">Bright frosted surfaces, same VYZUN gradient.</p>
              </button>
            </div>
          </section>
        )}

        {step === "language" && (
          <section className="anim-rise">
            <h1 className="text-2xl font-semibold">{t("onboarding.chooseLanguage")}</h1>
            <div className="neon-search mt-4 flex items-center gap-2 px-4 py-3">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("settings.searchLanguages")}
                aria-label={t("settings.searchLanguages")}
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <div className="mt-4 max-h-[46vh] space-y-2 overflow-y-auto pr-1">
              {langs.map((l) => (
                <button
                  key={l.code}
                  onClick={() => update({ language: l.code })}
                  className={cn(
                    "flex w-full items-center justify-between rounded-xl border border-glass-border px-4 py-3 text-sm tap active:tap-active",
                    state.language === l.code && "bg-gradient-vyzun text-primary-foreground",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <Globe className="h-4 w-4 opacity-70" />
                    {l.label}
                  </span>
                  {state.language === l.code && <Check className="h-4 w-4" />}
                </button>
              ))}
              {langs.length === 0 && (
                <p className="py-6 text-center text-sm text-muted-foreground">No language matches “{query}”.</p>
              )}
            </div>
            <button
              onClick={() => setStep("auth")}
              className="mt-6 w-full rounded-xl bg-gradient-vyzun py-3 font-semibold text-primary-foreground tap active:tap-active"
            >
              Continue
            </button>
          </section>
        )}

        {step === "auth" && (
          <section className="anim-rise">
            <h1 className="text-2xl font-semibold">{t("onboarding.join")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Sign in later if you prefer — guest mode works fully on this device.
            </p>
            <div className="mt-6 space-y-3">
              <SignInButton
                client={lovable.auth}
                callbackURL="/?welcome=1"
                errorCallbackURL="/"
                locale={state.language}
                onSignedIn={() => { void router.invalidate(); }}
                onError={(error) => setAuthError(error.message || "Sign-in didn't complete. Please try again.")}
              >
                <button type="button" className="glass-card flex w-full items-center gap-3 px-5 py-4 text-left tap active:tap-active">
                  <LogIn className="h-5 w-5 shrink-0 text-cyan" />
                  <span className="min-w-0">
                    <span className="block font-medium">Sign in</span>
                    <span className="text-xs text-muted-foreground">Google, email and password, or an email code</span>
                  </span>
                </button>
              </SignInButton>
              <SignUpButton
                client={lovable.auth}
                callbackURL="/?welcome=1"
                errorCallbackURL="/"
                locale={state.language}
                onSignedIn={() => { void router.invalidate(); }}
                onError={(error) => setAuthError(error.message || "Your account couldn't be created. Please try again.")}
              >
                <button type="button" className="glass-card flex w-full items-center gap-3 px-5 py-4 text-left tap active:tap-active">
                  <Mail className="h-5 w-5 shrink-0 text-magenta" />
                  <span className="min-w-0">
                    <span className="block font-medium">Create account</span>
                    <span className="text-xs text-muted-foreground">{t("onboarding.secure")}</span>
                  </span>
                </button>
              </SignUpButton>

              {authError && (
                <p role="alert" className="text-xs text-destructive">
                  {authError}
                </p>
              )}

              <button
                onClick={continueAsGuest}
                className="w-full rounded-xl bg-gradient-vyzun py-3 font-semibold text-primary-foreground tap active:tap-active"
              >
                Continue as Guest
              </button>
              <p className="text-center text-[11px] text-muted-foreground">
                Guest mode keeps your scans, Aura Cards and preferences on this device and syncs
                supported data once you sign in.
              </p>
              <p className="text-center text-[11px] text-muted-foreground">
                {t("onboarding.agree")}{" "}
                <Link to="/terms" className="font-semibold text-cyan underline-offset-2 hover:underline">{t("settings.terms")}</Link>
                {" · "}
                <Link to="/privacy" className="font-semibold text-cyan underline-offset-2 hover:underline">{t("settings.privacyPolicy")}</Link>
              </p>
            </div>
          </section>
        )}

        {step === "profile" && (
          <section className="anim-rise">
            <h1 className="text-2xl font-semibold">{t("onboarding.pickUsername")}</h1>
            <div className="glass-card mt-4 flex items-center gap-2 px-4 py-3">
              <User className="h-4 w-4 text-muted-foreground" />
              <span className="text-muted-foreground">@</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="yourname"
                aria-label="Username"
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <button
              onClick={saveProfile}
              className="mt-6 w-full rounded-xl bg-gradient-vyzun py-3 font-semibold text-primary-foreground tap active:tap-active"
            >
              Enter SCAN
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
