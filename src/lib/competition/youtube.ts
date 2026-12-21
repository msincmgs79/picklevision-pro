/**
 * Turns whatever YouTube link a director pastes into an embeddable player URL.
 * Accepts a video or live link (youtube.com/watch?v=, youtu.be/, /live/ID) or
 * a channel's own ID (youtube.com/channel/UC…), which always shows that
 * channel's current live stream.
 */
export function youtubeEmbed(link?: string): string | null {
  if (!link) return null;
  let u: URL;
  try {
    u = new URL(link.trim().startsWith("http") ? link.trim() : `https://${link.trim()}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const ok = (id?: string | null) => (id && /^[\w-]{6,}$/.test(id) ? id : null);
  let id: string | null = null;
  if (host === "youtu.be") id = ok(u.pathname.slice(1));
  else if (host === "youtube.com") {
    const [, a, b] = u.pathname.split("/");
    if (a === "watch") id = ok(u.searchParams.get("v"));
    else if (a === "live" || a === "embed" || a === "shorts") id = ok(b);
    else if (a === "channel" && ok(b)) return `https://www.youtube.com/embed/live_stream?channel=${b}&autoplay=1&mute=1`;
  }
  return id ? `https://www.youtube.com/embed/${id}?autoplay=1&mute=1` : null;
}
