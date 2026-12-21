import { NextResponse } from "next/server";
import { getStripe, stripeConfigured, serviceRoleConfigured } from "../../../../lib/stripe";
import { createClient } from "../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Item = { kind: "request" | "entry"; id: string; clubId: string; eventName: string; division?: string; players: number; fee: number; payOnline: boolean; paid: boolean };

// Starts a Stripe Checkout for a competition entry fee (THB). The player can
// only pay for their own request or entry; the amount comes from the event,
// never from the browser. The Stripe webhook marks it paid (mark_entry_paid).
export async function POST(req: Request) {
  if (!stripeConfigured) return NextResponse.json({ error: "Online payment isn't switched on yet. Pay at the club." }, { status: 503 });
  if (!serviceRoleConfigured) return NextResponse.json({ error: "Server key isn't set in the deployment." }, { status: 503 });

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { kind?: string; id?: string };
  // The player's own entries, worked out on the server from their login.
  const { data, error } = await supabase.rpc("my_competition_entries");
  if (error) return NextResponse.json({ error: "Couldn't load your entries." }, { status: 500 });
  const item = ((data as Item[]) ?? []).find((x) => x.kind === body.kind && x.id === body.id);
  if (!item) return NextResponse.json({ error: "Entry not found." }, { status: 404 });
  if (item.paid) return NextResponse.json({ error: "This entry is already paid." }, { status: 400 });
  if (!item.payOnline || !(item.fee > 0)) return NextResponse.json({ error: "This event takes payment at the club." }, { status: 400 });

  const origin = req.headers.get("origin") || new URL(req.url).origin;
  const amount = item.fee * item.players;
  try {
    const session = await getStripe().checkout.sessions.create({
      mode: "payment",
      customer_email: user.email || undefined,
      line_items: [
        {
          price_data: {
            currency: "thb",
            unit_amount: Math.round(item.fee * 100),
            product_data: { name: `${item.eventName} entry`, description: [item.division, item.players > 1 ? `${item.players} players` : "1 player"].filter(Boolean).join(" · ") },
          },
          quantity: item.players,
        },
      ],
      success_url: `${origin}/compete/me?paid=1`,
      cancel_url: `${origin}/compete/me`,
      client_reference_id: user.id,
      metadata: { kind: "entry_fee", club_id: item.clubId, target: item.kind, target_id: item.id, amount: String(amount), user_id: user.id },
      payment_intent_data: { metadata: { kind: "entry_fee", club_id: item.clubId, target: item.kind, target_id: item.id } },
    });
    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error("entry checkout error:", (err as Error)?.message);
    return NextResponse.json({ error: "Couldn't start payment. Try again, or pay at the club." }, { status: 500 });
  }
}

