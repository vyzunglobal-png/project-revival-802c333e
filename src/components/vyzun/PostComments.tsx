import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { CommentThread } from "@/components/vyzun/CommentThread";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { isRealPostId } from "@/lib/feed-post-actions";

/** Comments for one Vibe Feed post, in a bottom sheet. */
export function PostComments({ postId, onClose, onDelta, onSignIn }: { postId: string | null; onClose: () => void; onDelta: (postId: string, delta: number) => void; onSignIn?: (() => void) | undefined }) {
  const { session, profile } = useVyzunSession();
  const navigate = useNavigate();
  const [count, setCount] = useState(0);
  return (
    <Drawer open={!!postId} onOpenChange={open => { if (!open) onClose(); }} shouldScaleBackground={false}>
      <DrawerContent className="max-h-[80dvh]">
        <DrawerHeader><DrawerTitle>Comments{count ? ` · ${count}` : ""}</DrawerTitle><DrawerDescription>Kind words only. Your @username is shown on your comments.</DrawerDescription></DrawerHeader>
        <CommentThread kind="post" targetId={postId} userId={session?.user.id} username={profile?.username} avatarUrl={profile?.avatar_url}
          onSignIn={onSignIn} onCount={setCount} onDelta={delta => { if (postId) onDelta(postId, delta); }}
          // Back from the profile returns to this post in the Vibe Feed.
          beforeProfile={async () => { const id = postId; onClose(); if (id) await navigate({ to: "/secrets", search: { tab: "feed", ...(isRealPostId(id) ? { post: id } : {}) }, replace: true }); }} />
      </DrawerContent>
    </Drawer>
  );
}
