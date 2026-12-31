import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

export function ActionDialog({ title, description, children, onClose, className }: { title: string | null; description?: string | undefined; children?: ReactNode; onClose: () => void; className?: string | undefined }) {
  return <Dialog open={!!title} onOpenChange={open => { if (!open) onClose(); }}><DialogContent className={cn("max-h-[85dvh] overflow-y-auto border-border bg-popover sm:max-w-lg", className)}><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>{children}</DialogContent></Dialog>;
}