import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ManageAccountButton } from "@lovable.dev/lovable-auth-js";
import { lovable } from "@/integrations/lovable-client";
import { ActionDialog } from "./ActionDialog";

/** "Are you sure?" step with a busy state for Log out, Reset and similar actions. */
export function ConfirmDialog({ title, body, confirmLabel, busyLabel, danger, busy, onConfirm, onClose }: { title: string | null; body: string; confirmLabel: string; busyLabel: string; danger?: boolean; busy: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <ActionDialog title={title} description={body} onClose={() => { if (!busy) onClose(); }}>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant={danger ? "destructive" : "default"} disabled={busy} onClick={onConfirm}>{busy ? busyLabel : confirmLabel}</Button>
      </div>
    </ActionDialog>
  );
}

const GUIDELINES = [
  "Be kind. Bullying, harassment, hate speech and threats are removed.",
  "No doxxing: never share someone's private details, photos or location without consent.",
  "No nudity, sexual content or content that sexualises minors. VYZUN is for ages 13 and up.",
  "Post only what you made or have the right to share.",
  "No scams, spam or pretending to be someone else.",
  "Anonymous does not mean unaccountable: every message is safety-checked and can be reported.",
];

export function GuidelinesDialog({ open, onClose, onReport }: { open: boolean; onClose: () => void; onReport: () => void }) {
  return (
    <ActionDialog title={open ? "Community guidelines & safety" : null} description="What keeps VYZUN safe for everyone." onClose={onClose}>
      <ul className="grid gap-2 text-sm">{GUIDELINES.map(rule => <li key={rule} className="rounded-xl border border-border px-3 py-2">{rule}</li>)}</ul>
      <p className="text-xs text-muted-foreground">To report something, open the ⋯ menu on any post, Reel, chat or profile. In an emergency, contact local emergency services first.</p>
      <Button variant="outline" onClick={onReport}>Report a problem to support</Button>
    </ActionDialog>
  );
}


/** Passwords, sign-in methods and devices are managed on the secure account page. */
export function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => { setProblem(null); onClose(); };
  return (
    <ActionDialog title={open ? "Manage account" : null} description="Change your password, sign-in methods and where you're signed in on your secure VYZUN account page." onClose={close}>
      {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ManageAccountButton client={lovable.auth} mode="tab" onError={(error) => setProblem(error.message || "Your account page couldn't open. Try again.")}>
          <Button type="button">Open account page</Button>
        </ManageAccountButton>
      </div>
    </ActionDialog>
  );
}
