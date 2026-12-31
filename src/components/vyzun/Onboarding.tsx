import { toast } from "sonner";
import { Link, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { lovable } from "@/integrations/lovable-client";
import { useEffect, useMemo, useState } from "react";
import { AtSign, Check, Globe, Mail, Moon, Search, Sun, User } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { LANGUAGES, useT, useVyzun, type ThemeName } from "@/lib/vyzun-store";
import { supabase } from "@/integrations/supabase/client";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { checkUsername, claimProfile, ensureProfile } from "@/lib/vyzun-account.functions";
import { PENDING_USERNAME_KEY, normalizeUsername, usernameProblem } from "@/lib/username";
import { useDebounced } from "@/hooks/use-debounced";
import { Logo, Wordmark } from "./Logo";
import { cn } from "@/lib/utils";

type Step = "theme" | "language" | "auth" | "profile";
const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const HOME_AFTER_SIGN_IN = "/?welcome=1";
const HOME_FOR_NEW_ACCOUNT = "/?welcome=new";

/** Live check of a handle while it is typed: is it free, and what to pick instead when it is not. */
function useUsernameCheck(raw: string, own?: string) {
  const handle = normalizeUsername(raw);
  const settled = useDebounced(handle, 350);
  const check = useServerFn(checkUsername);
  const shapeProblem = handle ? usernameProblem(handle) : null;
  const query = useQuery({
    queryKey: ["username-check", settled],
    enabled: settled.length > 0 && usernameProblem(settled) === null,
    staleTime: 15_000,
    queryFn: () => check({ data: { username: settled } }),
  });
  // The handle this account already holds is theirs to keep.
  const found = settled === handle && !shapeProblem ? query.data : undefined;
  const current = found && own && found.username === own ? { ...found, available: true, suggestions: [] } : found;
  return { handle, shapeProblem, checking: !!handle && !shapeProblem && (settled !== handle || query.isFetching), failed: settled === handle && query.isError, result: current };
}

/** The @username box with its availability line and tap-to-use suggestions. */
function UsernameField({ value, onChange, state }: { value: string; onChange: (value: string) => void; state: ReturnType<typeof useUsernameCheck> }) {
  const { handle, shapeProblem, checking, failed, result } = state;
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 rounded-xl border border-glass-border px-3 py-2">
        <AtSign className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          value={value}
          onChange={(e) => onChange(normalizeUsername(e.target.value))}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" maxLength={24}
          placeholder="yourname"
          aria-label="Username"
          className="w-full bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
        />
        {result?.available && <Check className="h-4 w-4 shrink-0 text-cyan" aria-hidden="true" />}
      </label>
      <p role="status" className={cn("min-h-4 text-xs", result && !result.available || shapeProblem ? "text-destructive" : "text-muted-foreground")}>
        {!handle ? "Lowercase letters, numbers, dots and underscores." : shapeProblem ? shapeProblem : checking ? "Checking…" : failed ? "Usernames can't be checked right now. Try again." : result?.available ? `@${handle} is available.` : result ? `@${handle} is taken.` : ""}
      </p>
      {result && !result.available && result.suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Available usernames">
          {result.suggestions.map(name => (
            <button key={name} type="button" onClick={() => onChange(name)} className="rounded-full border border-glass-border px-3 py-1 text-xs font-semibold text-foreground tap active:tap-active">@{name}</button>
          ))}
        </div>
      )}
    </div>
  );
}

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
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [isNew, setIsNew] = useState(false);
  const [ownName, setOwnName] = useState<string | undefined>(undefined);
  const nameCheck = useUsernameCheck(username, ownName);

  /** Opens the secure sign-in step. Called straight from the tap so the browser allows its window. */
  function start(method: "google" | "email", create = false) {
    const address = email.trim().toLowerCase();
    if (method === "email" && !isEmail(address)) { setAuthError("Enter a valid email address."); return; }
    if (create) {
      if (nameCheck.shapeProblem || !nameCheck.handle) { setAuthError(nameCheck.shapeProblem ?? "Choose a username."); return; }
      if (!nameCheck.result?.available) { setAuthError(nameCheck.result ? "That username is taken. Pick one of the suggestions." : "Wait a moment while your username is checked."); return; }
      // Kept only as a pre-fill: the handle is saved to the account after sign-up, when the person confirms it.
      try { window.localStorage.setItem(PENDING_USERNAME_KEY, nameCheck.handle); } catch { /* private mode */ }
    }
    setAuthError(null);
    setBusy(true);
    const options = {
      callbackURL: HOME_AFTER_SIGN_IN, newUserCallbackURL: HOME_FOR_NEW_ACCOUNT, errorCallbackURL: "/", locale: state.language,
      loginMethod: method, ...(method === "email" ? { loginHint: address } : {}),
    };
    void (create ? lovable.auth.signUp(options) : lovable.auth.signIn(options))
      .then(({ error }) => {
        if (error) { if (error.name !== "AbortError") setAuthError(error.message || "Sign-in didn't complete. Please try again."); return; }
        void router.invalidate();
      })
      .catch(() => setAuthError("Sign-in couldn't connect. Please try again."))
      .finally(() => setBusy(false));
  }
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
      // A brand-new account confirms its @username before entering.
      if (params.get("welcome") === "new") {
        setIsNew(true);
        try { const saved = window.localStorage.getItem(PENDING_USERNAME_KEY); if (saved) setUsername(normalizeUsername(saved)); } catch { /* private mode */ }
      }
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
      if (isNew) { setOwnName(found.username); setUsername(current => current || found.username); setStep("profile"); return; }
      update(s => ({ onboarded: true, profile: { ...s.profile, username: found.username, displayName: found.display_name, authMode: "email" } }));
    })();
    return () => { alive = false; };
  }, [step, userId, update, isNew]);

  async function saveProfile() {
    const handle = normalizeUsername(username) || "vyzuner";

    if (userId) {
      const problem = usernameProblem(handle);
      if (problem) { setAuthError(problem); return; }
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
      try { window.localStorage.removeItem(PENDING_USERNAME_KEY); } catch { /* private mode */ }
    }

    update((s) => ({
      onboarded: true,
      profile: { ...s.profile, username: handle, displayName: handle, ...(userId ? { authMode: "email" as const } : {}) },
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
              <button
                type="button"
                onClick={() => start("google")}
                aria-busy={busy}
                className="glass-card flex w-full items-center gap-3 px-5 py-4 text-left tap active:tap-active"
              >
                <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>
                <span className="min-w-0">
                  <span className="block font-medium text-foreground">{t("onboarding.google")}</span>
                  <span className="text-xs text-muted-foreground">{t("onboarding.secure")}</span>
                </span>
              </button>

              <form
                noValidate
                onSubmit={(e) => { e.preventDefault(); start("email", mode === "signup"); }}
                className="glass-card space-y-3 px-5 py-4"
              >
                <span className="flex items-center gap-3 text-sm font-medium text-foreground">
                  <Mail className="h-5 w-5 text-magenta" /> {mode === "signup" ? "Create your VYZUN account" : "Continue with Email"}
                </span>
                {mode === "signup" && <UsernameField value={username} onChange={setUsername} state={nameCheck} />}
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  aria-label="Email address"
                  className="w-full rounded-xl border border-glass-border bg-transparent px-3 py-2 text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
                />
                <p className="text-[11px] text-muted-foreground">
                  {mode === "signup" ? "You'll choose your password on the next, secure step. It works on any device." : "You'll enter your password on the next, secure step."}
                </p>
                <button
                  type="submit"
                  disabled={busy || !email.trim()}
                  className="w-full rounded-xl border border-glass-border py-2.5 text-sm font-semibold text-foreground tap active:tap-active disabled:opacity-60"
                >
                  {mode === "signup" ? "Create account" : "Sign in"}
                </button>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <button type="button" onClick={() => { setMode(mode === "signup" ? "signin" : "signup"); setAuthError(null); }} className="font-semibold text-cyan underline-offset-2 hover:underline">
                    {mode === "signup" ? "I already have an account" : "New here? Create an account"}
                  </button>
                  {mode === "signin" && (
                    <button type="button" disabled={busy} onClick={() => start("email")} className="text-muted-foreground underline-offset-2 hover:underline">
                      Forgot password?
                    </button>
                  )}
                </div>
              </form>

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
            {userId ? (
              <div className="glass-card mt-4 px-4 py-3"><UsernameField value={username} onChange={setUsername} state={nameCheck} /></div>
            ) : (
              <div className="glass-card mt-4 flex items-center gap-2 px-4 py-3">
                <User className="h-4 w-4 text-muted-foreground" />
                <span className="text-muted-foreground">@</span>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="yourname"
                  aria-label="Username"
                  className="w-full bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
                />
              </div>
            )}
            {authError && <p role="alert" className="mt-2 text-xs text-destructive">{authError}</p>}
            <button
              onClick={saveProfile}
              disabled={busy}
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
