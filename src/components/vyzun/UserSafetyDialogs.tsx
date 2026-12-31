import { useState } from "react";
import { Ban } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ActionDialog } from "./ActionDialog";
import { REPORT_REASONS, submitReport, useBlockActions, type ReportKind, type ReportReason } from "@/lib/safety-actions";

export type ReportTarget = { kind: ReportKind; targetId: string };

/** The report-reason picker and the block confirmation, shared by chat and profile menus. */
export function UserSafetyDialogs({ me, userId, handle, report, onReportClose, confirmBlock, onBlockClose, onBlocked }: {
  me: string | undefined; userId: string | null | undefined; handle: string;
  report: ReportTarget | null; onReportClose: () => void;
  confirmBlock: boolean; onBlockClose: () => void; onBlocked?: (() => void) | undefined;
}) {
  const { setBlocked } = useBlockActions(me);
  const [busy, setBusy] = useState(false);

  async function sendReport(reason: ReportReason) {
    if (!me || !report) return;
    setBusy(true);
    const result = await submitReport(me, report.kind, report.targetId, reason);
    setBusy(false);
    onReportClose();
    if (result.ok) toast.success("Thanks — our safety team will review this. We won't tell them who reported.");
    else toast.error(result.message);
  }

  async function block() {
    if (!userId) return;
    setBusy(true);
    const error = await setBlocked(userId, true);
    setBusy(false);
    onBlockClose();
    if (error) { toast.error(error); return; }
    toast.success(`${handle} is blocked. They can't message you, and you won't see their Reels.`);
    onBlocked?.();
  }

  return <>
    <ActionDialog title={report ? (report.kind === "chat" ? "Report chat" : report.kind === "reel" ? "Report Reel" : `Report ${handle}`) : null} description="Why are you reporting this? Reports are private." onClose={onReportClose}>
      <div className="grid gap-2">{REPORT_REASONS.map(reason => <Button key={reason.key} variant="outline" disabled={busy} className="justify-start" onClick={() => void sendReport(reason.key)}>{reason.label}</Button>)}</div>
    </ActionDialog>
    <ActionDialog title={confirmBlock ? `Block ${handle}?` : null} description="They won't be able to message you, and their Reels will be hidden from you. They aren't notified." onClose={onBlockClose}>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" disabled={busy} onClick={onBlockClose}>Cancel</Button>
        <Button variant="destructive" disabled={busy} onClick={() => void block()}><Ban />{busy ? "Blocking…" : "Block"}</Button>
      </div>
    </ActionDialog>
  </>;
}
