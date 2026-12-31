import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { CommentThread } from "@/components/vyzun/CommentThread";
import { commentsKey } from "@/lib/comments";

export const reelCommentsKey = (reelId: string | null) => commentsKey("reel", reelId);

/** Comments for one Reel, in a bottom sheet. */
export function ReelComments({ reelId, userId, username, avatarUrl, creatorId, onClose, onSignIn, onDelta }: {
  reelId: string | null; userId?: string; username?: string; avatarUrl?: string | null; creatorId?: string;
  onClose: () => void; onSignIn: () => void; onDelta: (reelId: string, delta: number) => void;
}) {
  const navigate = useNavigate();
  const [count, setCount] = useState(0);
  return (
    <Drawer open={!!reelId} onOpenChange={open => { if (!open) onClose(); }} shouldScaleBackground={false}>
      <DrawerContent className="max-h-[80dvh]">
        <DrawerHeader><DrawerTitle>Comments{count ? ` · ${count}` : ""}</DrawerTitle><DrawerDescription>Kind words only — every comment is AI safety-checked.</DrawerDescription></DrawerHeader>
        <CommentThread kind="reel" targetId={reelId} userId={userId} username={username} avatarUrl={avatarUrl} canModerate={!!userId && creatorId === userId}
          onSignIn={onSignIn} onCount={setCount} onDelta={delta => { if (reelId) onDelta(reelId, delta); }}
          // Back from the profile returns to this Reel.
          beforeProfile={async () => { const id = reelId; onClose(); if (id) await navigate({ to: "/reels", search: { reel: id }, replace: true }); }} />
      </DrawerContent>
    </Drawer>
  );
}
