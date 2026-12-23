"""Plan check for the analysis API: only analyse videos the caller has paid for.

The app calls this server straight from the browser, so without a check anyone with
the address could analyse any video. A match can only get a video by spending the
user's allowance or a credit (the charge_match_video trigger in the app's database),
so a run is allowed when the video is attached to a match the caller can see: their
own, or a linked student's. The database decides that, using the caller's app login.

Settings (off unless REQUIRE_PLAN=1):
  REQUIRE_PLAN        1 to turn the check on
  SUPABASE_URL        the app's Supabase project address
  SUPABASE_ANON_KEY   the app's public (anon) key
  MEDIA_URL_PREFIXES  where the app's videos live, up to and including the bucket,
                      comma separated. Must name the bucket: anyone can own another
                      bucket on the same host and copy a match's file name into it.
"""
import logging
import os
from urllib.parse import unquote, urlsplit

import requests
from fastapi import HTTPException, Request
from fastapi.concurrency import run_in_threadpool

logger = logging.getLogger(__name__)

REQUIRE_PLAN = os.getenv("REQUIRE_PLAN", "0") == "1"
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
MEDIA_URL_PREFIXES = [p.strip().rstrip("/") + "/" for p in os.getenv("MEDIA_URL_PREFIXES", "").split(",") if p.strip()]

NOT_YOURS = "This video isn't one of your matches. Upload it as a match first."


def video_key(url: str) -> str | None:
    """Storage key (matches.video_path) of a signed video link, or None if the link
    doesn't point into the app's own storage."""
    try:
        u = urlsplit(url)
        where = f"{u.scheme}://{u.netloc}{u.path}"
    except ValueError:
        return None
    for prefix in MEDIA_URL_PREFIXES:
        if where.startswith(prefix):
            key = unquote(where[len(prefix):])
            bad = not key or "\\" in key or any(part in ("", ".", "..") for part in key.split("/"))
            return None if bad else key
    return None


def check(authorization: str | None, video_url) -> None:
    """Raise unless the signed-in caller may analyse this video."""
    if not (SUPABASE_URL and SUPABASE_ANON_KEY and MEDIA_URL_PREFIXES):
        logger.error("[PLAN] REQUIRE_PLAN=1 needs SUPABASE_URL, SUPABASE_ANON_KEY and MEDIA_URL_PREFIXES")
        raise HTTPException(503, "The analysis server's plan check isn't set up.")
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(401, "Sign in to analyse a match.")
    key = video_key(video_url) if isinstance(video_url, str) else None
    if not key:
        raise HTTPException(403, NOT_YOURS)
    try:
        r = requests.get(
            f"{SUPABASE_URL}/rest/v1/matches",
            params={"select": "id", "video_path": f"eq.{key}", "limit": "1"},
            headers={"apikey": SUPABASE_ANON_KEY, "authorization": f"Bearer {token.strip()}"},
            timeout=10,
        )
    except requests.RequestException:
        raise HTTPException(503, "Couldn't check your plan. Try again.")
    if r.status_code == 401:
        raise HTTPException(401, "Your sign-in has expired. Refresh the page.")
    if r.status_code != 200:
        logger.error(f"[PLAN] match lookup failed: {r.status_code}")
        raise HTTPException(503, "Couldn't check your plan. Try again.")
    if not r.json():
        raise HTTPException(403, NOT_YOURS)


async def require_plan(request: Request) -> None:
    """App-wide dependency, so every POST route is covered, including new ones."""
    if not REQUIRE_PLAN or request.method != "POST":
        return
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(400, "Invalid request body.")
    url = body.get("videoUrl") if isinstance(body, dict) else None
    await run_in_threadpool(check, request.headers.get("authorization"), url)
