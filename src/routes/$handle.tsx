import { createFileRoute, Link, Navigate, notFound } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { normalizeHandle, profileDisplayLink } from "@/lib/vyzun-links";

type SharedProfile = { username: string; displayName: string; bio: string; vibers: number };

/** Public profile address (/<handle> or /@<handle>): carries the person's name and handle into link previews, then opens their profile. */
export const Route = createFileRoute("/$handle")({
  loader: async ({ params }): Promise<SharedProfile> => {
    const handle = normalizeHandle(params.handle);
    if (!handle) throw notFound();
    let row: { username: string; display_name: string; bio: string; vibers_count: number } | null = null;
    try {
      const { data } = await supabase.from("profiles").select("username,display_name,bio,vibers_count").eq("username", handle).maybeSingle();
      row = data;
    } catch { /* the preview falls back to the handle alone */ }
    // A private or missing profile still opens the profile screen, which explains what is visible.
    return { username: row?.username ?? handle, displayName: row?.display_name || row?.username || handle, bio: row?.bio ?? "", vibers: row?.vibers_count ?? 0 };
  },
  head: ({ loaderData, params }) => {
    const handle = loaderData?.username ?? normalizeHandle(params.handle);
    if (!handle) return { meta: [{ title: "VYZUN" }, { name: "robots", content: "noindex" }] };
    const title = `${loaderData?.displayName ?? handle} (@${handle}) on VYZUN`;
    const description = (loaderData?.bio || `Vibe with @${handle} on VYZUN — ${profileDisplayLink(handle)}`).slice(0, 160);
    return { meta: [
      { title }, { name: "description", content: description },
      { property: "og:title", content: title }, { property: "og:description", content: description },
      { property: "og:type", content: "profile" }, { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: title }, { name: "twitter:description", content: description },
    ] };
  },
  component: HandlePage,
  notFoundComponent: () => (
    <div className="flex min-h-dvh items-center justify-center px-5 text-center">
      <div><h1 className="font-display text-xl font-semibold">This page doesn't exist</h1><Link to="/" className="mt-4 inline-block font-semibold text-cyan underline">Go to VYZUN</Link></div>
    </div>
  ),
  errorComponent: () => (
    <div className="flex min-h-dvh items-center justify-center px-5 text-center">
      <div><h1 className="font-display text-xl font-semibold">This profile didn't load</h1><Link to="/" className="mt-4 inline-block font-semibold text-cyan underline">Go to VYZUN</Link></div>
    </div>
  ),
});

function HandlePage() {
  const profile = Route.useLoaderData();
  return <Navigate to="/profile" search={{ u: profile.username }} replace />;
}
