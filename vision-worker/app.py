"""Match Vision worker API.

The browser starts a job, polls it, and when the video is rendered hands the
worker two presigned upload URLs (the app's own /api/storage signs them under
the match owner's folder), so the worker never holds storage keys. The same
image runs on the laptop today and on a cloud GPU server later.

Routes are served both at / and under /vision, so it works behind a path-based
tunnel (https://host/vision/...) or on its own hostname.
"""
from __future__ import annotations

import fnmatch
import json
import logging
import os
import queue
import shutil
import threading
import time
import traceback
import uuid
from urllib.parse import urlparse

import requests
from fastapi import APIRouter, BackgroundTasks, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from mv import __version__
from mv.video import prune_cache

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("mv.app")

DATA = os.getenv("VISION_DATA_DIR", "/data/jobs")
ALLOWED_HOSTS = [h.strip() for h in os.getenv(
    "ALLOWED_MEDIA_HOSTS", "*.r2.cloudflarestorage.com,*.supabase.co,*.r2.dev").split(",") if h.strip()]
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
REQUIRE_AUTH = os.getenv("VISION_REQUIRE_AUTH", "1") != "0"
if SUPABASE_URL:
    ALLOWED_HOSTS.append(urlparse(SUPABASE_URL).hostname or "")
_tok_cache: dict[str, tuple[str, float]] = {}
KEEP_S = int(os.getenv("VISION_KEEP_SECONDS", str(3 * 86400)))
ACTIVE = {"queued", "running", "rendered", "uploading"}

os.makedirs(DATA, exist_ok=True)
_jobs: dict[str, dict] = {}
_lock = threading.Lock()
_q: "queue.Queue[str]" = queue.Queue()
_models = {"seg": None, "ball": None, "last_used": 0.0}


def _host_ok(url: str) -> bool:
    if os.getenv("VISION_ALLOW_LOCAL") == "1" and os.path.exists(url):
        return True  # local test runs only
    u = urlparse(url)
    if u.scheme != "https":
        return False
    return any(fnmatch.fnmatch(u.hostname or "", pat) for pat in ALLOWED_HOSTS)


def _user(authorization: str | None) -> str:
    """Supabase user id for the caller's app login (Bearer access token).

    Every job route needs it: only signed-in PickleVision users can start jobs,
    and only the match owner can see or save their own job.
    """
    if not REQUIRE_AUTH:
        return "local"
    if not (SUPABASE_URL and SUPABASE_ANON_KEY):
        raise HTTPException(503, "Match Vision sign-in isn't configured on the AI server.")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in to use Match Vision.")
    tok = authorization.split(" ", 1)[1].strip()
    hit = _tok_cache.get(tok)
    if hit and hit[1] > time.time():
        return hit[0]
    try:
        r = requests.get(f"{SUPABASE_URL}/auth/v1/user", headers={"apikey": SUPABASE_ANON_KEY,
                         "authorization": f"Bearer {tok}"}, timeout=10)
    except requests.RequestException:
        raise HTTPException(503, "Couldn't check your sign-in. Try again.")
    if r.status_code != 200 or not r.json().get("id"):
        raise HTTPException(401, "Your sign-in has expired. Refresh the page.")
    uid = r.json()["id"]
    if len(_tok_cache) > 2000:
        _tok_cache.clear()
    _tok_cache[tok] = (uid, time.time() + 300)
    return uid


def _own(job, uid):
    if REQUIRE_AUTH and job.get("ownerId") != uid:
        raise HTTPException(404, "Job not found.")


def _save(job):
    d = os.path.join(DATA, job["id"])
    os.makedirs(d, exist_ok=True)
    tmp = os.path.join(d, "job.json.tmp")
    with open(tmp, "w") as f:
        json.dump({k: v for k, v in job.items() if not k.startswith("_")}, f)
    os.replace(tmp, os.path.join(d, "job.json"))


def _update(job_id, **kw):
    with _lock:
        job = _jobs[job_id]
        job.update(kw)
        job["updatedAt"] = time.time()
        _save(job)
        return dict(job)


def _public(job):
    keys = ("id", "matchId", "status", "stage", "progress", "error", "createdAt", "updatedAt",
            "startedAt", "finishedAt", "uploadError", "seconds")
    out = {k: job.get(k) for k in keys}
    out["jobId"] = job["id"]
    out["needsUpload"] = job.get("status") == "rendered"
    if job.get("status") == "queued":
        with _lock:
            ahead = [j for j in _jobs.values() if j.get("status") in ("queued", "running")
                     and j.get("createdAt", 0) < job.get("createdAt", 0)]
        out["queuePosition"] = len(ahead)
    return out


def _get_models():
    from mv.models import BallDetector, PersonSegmenter

    if _models["seg"] is None:
        _models["seg"] = PersonSegmenter()
    if _models["ball"] is None:
        _models["ball"] = BallDetector()
    _models["last_used"] = time.time()
    return _models["seg"], _models["ball"]


def _worker():
    from mv.run import run

    while True:
        job_id = _q.get()
        job = _jobs.get(job_id)
        if not job or job.get("status") != "queued":
            continue
        _update(job_id, status="running", stage="download", progress=0.0, startedAt=time.time(), error=None)
        try:
            seg, ball = _get_models()
            last = [0.0]

            def cb(stage, p):
                if p - last[0] >= 0.005 or stage != _jobs[job_id].get("stage"):
                    last[0] = p
                    _update(job_id, stage=stage, progress=p)

            res = run(job["videoUrl"], job["corners"], os.path.join(DATA, job_id),
                      player_names=job.get("playerNames") or {}, progress_cb=cb, segmenter=seg, ball_det=ball)
            _update(job_id, status="rendered", stage="upload", progress=1.0, finishedAt=time.time(),
                    seconds=round(res["seconds"], 1), videoUrl=None)
        except Exception as e:  # report, don't crash the worker
            log.error("job %s failed: %s\n%s", job_id, e, traceback.format_exc())
            _update(job_id, status="error", error=str(e)[:500], videoUrl=None)
        finally:
            _models["last_used"] = time.time()


def _janitor():
    while True:
        time.sleep(600)
        try:
            idle = float(os.getenv("VISION_UNLOAD_IDLE_S", "900"))
            if _models["seg"] is not None and time.time() - _models["last_used"] > idle and _q.empty():
                _models["seg"] = _models["ball"] = None  # free GPU memory for the main API
                try:
                    import torch

                    torch.cuda.empty_cache()
                except Exception:
                    pass
            now = time.time()
            with _lock:
                old = [j for j in _jobs.values() if j.get("status") not in ACTIVE
                       and now - j.get("updatedAt", now) > KEEP_S]
            for j in old:
                shutil.rmtree(os.path.join(DATA, j["id"]), ignore_errors=True)
                with _lock:
                    _jobs.pop(j["id"], None)
            prune_cache()
        except Exception as e:
            log.warning("janitor: %s", e)


def _load_jobs():
    for name in os.listdir(DATA):
        p = os.path.join(DATA, name, "job.json")
        if not os.path.exists(p):
            continue
        try:
            with open(p) as f:
                job = json.load(f)
        except Exception:
            continue
        if job.get("status") in ("queued", "running"):
            if job.get("videoUrl"):
                job["status"] = "queued"  # restarted mid-job: run it again
            else:
                job["status"] = "error"
                job["error"] = "The worker restarted. Please start Match Vision again."
        if job.get("status") == "uploading":
            job["status"] = "rendered"
        _jobs[job["id"]] = job
    for job in sorted(_jobs.values(), key=lambda j: j.get("createdAt", 0)):
        if job.get("status") == "queued":
            _q.put(job["id"])


class JobIn(BaseModel):
    matchId: str
    videoUrl: str
    corners: list[list[float]]
    playerNames: dict[str, str] | None = None


class UploadIn(BaseModel):
    overlayUrl: str
    timelineUrl: str


router = APIRouter()


@router.get("/health")
def health():
    gpu = None
    try:
        import torch

        gpu = torch.cuda.get_device_name(0) if torch.cuda.is_available() else None
    except Exception:
        pass
    from mv.render import encoder

    return {"ok": True, "service": "match-vision", "version": __version__, "gpu": gpu,
            "auth": "supabase" if (REQUIRE_AUTH and SUPABASE_URL and SUPABASE_ANON_KEY) else ("off" if not REQUIRE_AUTH else "missing"),
            "encoder": encoder()[1], "ballModel": os.path.exists(os.getenv("BALL_MODEL", "/models/tracknet-clean3a.pt")),
            "queue": _q.qsize()}


@router.post("/jobs")
def create_job(body: JobIn, authorization: str | None = Header(default=None)):
    uid = _user(authorization)
    if not _host_ok(body.videoUrl):
        raise HTTPException(400, "Video URL host is not allowed.")
    if REQUIRE_AUTH and f"/{uid}/" not in urlparse(body.videoUrl).path:
        raise HTTPException(403, "You can only run Match Vision on your own videos.")
    if len(body.corners) != 4:
        raise HTTPException(400, "Calibrate the court first: Match Vision needs the 4 court corners.")
    with _lock:
        for j in _jobs.values():
            if j["matchId"] == body.matchId and j.get("status") in ACTIVE and j.get("ownerId") == uid:
                return _public(j)
    now = time.time()
    job = {"id": uuid.uuid4().hex, "ownerId": uid, "matchId": body.matchId, "videoUrl": body.videoUrl,
           "corners": body.corners, "playerNames": body.playerNames or {}, "status": "queued",
           "stage": "queued", "progress": 0.0, "createdAt": now, "updatedAt": now}
    with _lock:
        _jobs[job["id"]] = job
        _save(job)
    _q.put(job["id"])
    return _public(job)


@router.get("/jobs")
def find_jobs(matchId: str, authorization: str | None = Header(default=None)):
    uid = _user(authorization)
    with _lock:
        js = sorted((j for j in _jobs.values() if j["matchId"] == matchId and (not REQUIRE_AUTH or j.get("ownerId") == uid)),
                    key=lambda j: -j.get("createdAt", 0))
    return {"jobs": [_public(j) for j in js[:5]]}


@router.get("/jobs/{job_id}")
def get_job(job_id: str, authorization: str | None = Header(default=None)):
    uid = _user(authorization)
    job = _jobs.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found.")
    _own(job, uid)
    return _public(job)


def _upload(job_id, overlay_url, timeline_url):
    d = os.path.join(DATA, job_id)
    try:
        for path, url, ctype in ((os.path.join(d, "timeline.json"), timeline_url, "application/json"),
                                 (os.path.join(d, "overlay.mp4"), overlay_url, "video/mp4")):
            size = os.path.getsize(path)
            with open(path, "rb") as f:
                r = requests.put(url, data=f, headers={"content-type": ctype, "content-length": str(size)},
                                 timeout=(20, 1800))
            if r.status_code >= 300:
                raise RuntimeError(f"upload failed ({r.status_code}): {r.text[:200]}")
        _update(job_id, status="done", stage="done", uploadError=None)
    except Exception as e:
        log.error("upload %s: %s", job_id, e)
        _update(job_id, status="rendered", uploadError=str(e)[:300])


@router.post("/jobs/{job_id}/upload")
def upload(job_id: str, body: UploadIn, bg: BackgroundTasks, authorization: str | None = Header(default=None)):
    uid = _user(authorization)
    job = _jobs.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found.")
    _own(job, uid)
    want = f"/{uid}/vision/{job['matchId']}/"
    if REQUIRE_AUTH and not (want in urlparse(body.overlayUrl).path and want in urlparse(body.timelineUrl).path):
        raise HTTPException(403, "Upload links must point at this match's own folder.")
    if job.get("status") == "uploading":
        return _public(job)
    if job.get("status") != "rendered":
        raise HTTPException(409, f"Job is {job.get('status')}, not ready to upload.")
    if not (_host_ok(body.overlayUrl) and _host_ok(body.timelineUrl)):
        raise HTTPException(400, "Upload URL host is not allowed.")
    _update(job_id, status="uploading", stage="upload")
    bg.add_task(_upload, job_id, body.overlayUrl, body.timelineUrl)
    return _public(_jobs[job_id])


app = FastAPI(title="PickleVision Match Vision", version=__version__)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.include_router(router)
app.include_router(router, prefix="/vision")


@app.on_event("startup")
def _startup():
    _load_jobs()
    threading.Thread(target=_worker, daemon=True, name="mv-worker").start()
    threading.Thread(target=_janitor, daemon=True, name="mv-janitor").start()
