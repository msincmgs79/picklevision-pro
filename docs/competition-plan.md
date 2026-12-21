# Competition hub — navigation and integration plan

PickleVision becomes one app for three kinds of people: **players** (analyse my
game, follow my matches), **coaches** (my students, drills) and **venues**
(run events, referee, TVs, stream). This document records how the Competition
platform from the page mockups fits into the existing app.

## Navigation decisions

1. **One "Competition" entry in the main menu, one hub behind it.**
   Desktop sidebar gets a *Compete* section with a single **Competition** item
   (with a LIVE pill while any court is live). Mobile bottom bar swaps *Shots*
   for **Compete**, so the bar stays at five destinations
   (Home · Matches · ＋ · Compete · Ratings). Shot Explorer is still one tap
   away from the dashboard and every match. Material and NN/g guidance: 3–5
   bottom destinations, top-level items must be peers.

2. **Section tabs inside the hub (local navigation).**
   `/compete` has its own tab bar, the same on phone and desktop:
   **Overview · Live · Draws · Schedule · Ladder · My events** for players and
   fans, then (after a spacer, visually quieter) **Referee · Run the club** for
   staff. This mirrors the mockups' bottom bar without nesting a second bottom
   bar inside the app.

3. **Works signed out.** Fans arrive from a QR code on the TV or a YouTube
   description. Every player-facing Competition page renders without an
   account; the header carries the club's brand, "powered by PickleVision".

4. **Task screens go full screen, no chrome.** The referee scorer
   (`/score/[court]`), venue TVs (`/tv/courts`, `/tv/results`) and the stream
   overlay (`/overlay/[court]`) hide the sidebar and bottom bar
   (`AppChrome.tsx`). A referee needs two huge buttons; a TV needs no menu; an
   overlay must be transparent.

5. **Separate staff door, same accounts.** Staff tools live in the Director
   Desk at `/admin`, with its own sign-in page (`/admin/login`, invite only)
   and its own menu. Fans and subscribers never see it; every Competition page
   stays open with no login. `src/app/admin/(desk)/layout.tsx` checks the
   role on every Desk page (`src/lib/competition/desk/access.ts`). Until
   `club_members` exists, any signed-in user gets the Desk in demo mode
   (sample data in their own browser). Referees score with a 6-digit code or
   QR per match, no account. Schema: `supabase/competition_admin.sql`.
   Super admins (the platform owner) always get full rights at every club:
   set `SUPER_ADMIN_EMAILS` on Vercel (server-only) and add a row to
   `platform_admins` once the SQL is applied.

6. **PickleVision is woven in, not bolted on.** Player profiles show
   PickleVision analysis and link to Ratings, Trends and highlight clips; the
   court view offers "Get AI clips of this match"; the overview links to the AI
   suite. A `players.user_id` column joins a club player to a PickleVision
   account.

## Route map

| Route | Mockup | Who |
|---|---|---|
| `/compete` | Club home | Everyone |
| `/compete/live` | Live courts | Fans, players |
| `/compete/live/[court]` | Court / match view | Fans, players |
| `/compete/draws?d=` | Draws & brackets | Players |
| `/compete/schedule?day=&mine=1` | Schedule (+ "only my matches") | Players |
| `/compete/ladder` | Ladder results (from the TV results board) | Players |
| `/compete/me` | Player profile (you) | Signed-in player |
| `/compete/players/[id]` | Player profile | Everyone |
| `/compete/score` | Sign-in "Refereeing today?" | Referee |
| `/score/[court]` | Referee scoring, full screen | Referee |
| `/admin/login` | Director Desk sign-in (invite only) | Staff |
| `/admin` | Director Desk: Today (needs you now, courts, up next) | Owner, admin, TD, desk |
| `/admin/events/[id]/…` | Event steps: setup, players, draws, schedule, run (Court Board), results | TD, owner (desk: run) |
| `/admin/players` (+ `/import`) | Club player list, CSV / paste import | TD, owner |
| `/admin/screens` | TV pairing, what each TV shows, streams, overlay links | TD, owner |
| `/admin/staff` | Invite staff, roles, activity log | Owner, admin |
| `/admin/settings` | Club, branding, courts, cameras, YouTube | Owner, admin |
| `/tv/courts` | Venue TV – live courts | TV kiosk |
| `/tv/results` | Venue TV – session results | TV kiosk |
| `/overlay/[court]` | YouTube stream overlay | OBS browser source |

The two "Live on YouTube" mockups are illustrations of the overlay on YouTube,
not pages to build. The sign-in mockup's email/Google flow is the existing
`/login`; LINE login and the referee code are covered by `/compete/score`.

## What is real vs. sample

- **Real:** navigation, every page above, responsive layouts, and the scoring
  rules engine (`src/lib/competition/scoring.ts`: side-out to 11 and rally to
  15/21, win by 2, second server, side-outs, game changes, undo by replay). The
  referee scorer saves every rally on the phone, so a refresh or Wi-Fi drop
  loses nothing. Tests: `npx tsx scripts/test-scoring.ts`.
- **Sample data:** the 88 Winter Open from the mockups, served through
  `src/lib/competition/data.ts`. Swap each function for a Supabase query.
- **Schema ready, not applied:** `supabase/competition.sql` (clubs, members and
  roles, players, courts, events, divisions, teams, matches, append-only
  `match_events`, RLS, and `submit_match_event()` for safe offline sync).

## Next steps (in order)

1. Apply `competition.sql` to Supabase; seed 88 Pickleball's courts and players.
2. Switch `data.ts` to Supabase reads; add Realtime subscriptions on live pages,
   TVs and the overlay (channel per match and per club).
3. Wire the scorer to `submit_match_event()` with an IndexedDB queue.
4. Gate `/compete/club` by role; add the TD's match-to-court assignment.
5. Subdomain per club (`88.yourplatform.app`) via middleware once the platform
   domain is chosen.
6. LINE login and "you're up next" push (web push already exists in the app).
