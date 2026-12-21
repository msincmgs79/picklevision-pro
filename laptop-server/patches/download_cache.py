"""Build-time patch: download each match video once, not once per analysis.

The app runs several analyses on a match one after another (shots, ball
tracking, players, player ratings), and each one downloads the whole video
from R2 again. For a 2.56 GB match that was ~4 minutes per step, so ~25
minutes of a ~30 minute breakdown was repeated downloads (21 Dec 2026).

download_video() now keeps a copy keyed by the object's address (the signed
URL without its changing query string). Later calls for the same video, and a
second request arriving while the first is still downloading, hard-link the
cached file instead of downloading again. Callers still get their own path and
still delete it afterwards. Old copies are evicted by age and total size. With VIDEO_CACHE_DIR on a
Docker volume (docker-compose.yml) the cache also survives restarts and
rebuilds, so a big match is fetched from storage once, not once per restart.
Results are identical; only the waiting changes.

Fails if download_video() changes, so the build can't silently skip it.
"""
import ast
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "main.py"
src = open(path, encoding="utf-8").read()

OLD = "def download_video(video_url: str) -> str:\n"
NEW_HEAD = "def _download_video_uncached(video_url: str) -> str:\n"

WRAPPER = '''

VIDEO_CACHE_DIR = os.getenv("VIDEO_CACHE_DIR", "/tmp/vcache")
VIDEO_CACHE_TTL = int(os.getenv("VIDEO_CACHE_TTL", str(3 * 3600)))             # seconds since last use
VIDEO_CACHE_MAX_BYTES = int(os.getenv("VIDEO_CACHE_MAX_BYTES", str(12 * 1024 ** 3)))
VIDEO_WORK_DIR = os.path.join(VIDEO_CACHE_DIR, "work")   # callers' copies: same disk, so hard links work
_VCACHE_LOCKS = {}
_VCACHE_LOCKS_GUARD = threading.Lock()


def _vcache_evict():
    try:
        items = []
        now = time.time()
        for n in os.listdir(VIDEO_WORK_DIR):        # copies left behind by a crash
            p = os.path.join(VIDEO_WORK_DIR, n)
            if now - os.stat(p).st_mtime > 86400:
                os.remove(p)
        for n in os.listdir(VIDEO_CACHE_DIR):
            p = os.path.join(VIDEO_CACHE_DIR, n)
            if not n.endswith(".mp4"):
                continue
            st = os.stat(p)
            if now - st.st_mtime > VIDEO_CACHE_TTL:
                os.remove(p)
            else:
                items.append((st.st_mtime, st.st_size, p))
        total = sum(s for _, s, _ in items)
        for _, size, p in sorted(items):            # oldest first
            if total <= VIDEO_CACHE_MAX_BYTES:
                break
            os.remove(p)
            total -= size
    except OSError as e:
        logger.warning(f"[VCACHE] evict: {e}")


def download_video(video_url: str) -> str:
    """Same contract as before (returns a temp .mp4 path the caller deletes),
    but each video is fetched from storage only once while it stays cached."""
    import hashlib
    key = hashlib.sha1(video_url.split("?", 1)[0].encode("utf-8")).hexdigest()
    os.makedirs(VIDEO_WORK_DIR, exist_ok=True)
    cached = os.path.join(VIDEO_CACHE_DIR, key + ".mp4")
    with _VCACHE_LOCKS_GUARD:
        lock = _VCACHE_LOCKS.setdefault(key, threading.Lock())
    with lock:                                       # a 2nd request for the same video waits for the 1st download
        if not os.path.exists(cached):
            tmp = _download_video_uncached(video_url)
            shutil.move(tmp, cached)                 # rename; copies if tmp is on another disk
            _vcache_evict()
        else:
            logger.info(f"[VCACHE] hit {key[:10]} ({os.path.getsize(cached) / 1e6:.1f} MB), no download")
        os.utime(cached, None)
        fd, out = tempfile.mkstemp(suffix=".mp4", dir=VIDEO_WORK_DIR)  # caller's own path (it deletes it after use)
        os.close(fd)
        os.remove(out)
        try:
            os.link(cached, out)                     # instant when on the same filesystem
        except OSError:
            shutil.copyfile(cached, out)
        return out
'''

if src.count(OLD) != 1 or "def sample_frames(" not in src:
    sys.exit("download_cache: download_video changed, patch not applied")
for need in ("import threading", "import time", "import tempfile", "import shutil"):
    if need not in src:
        sys.exit(f"download_cache: missing '{need}', patch not applied")
src = src.replace(OLD, NEW_HEAD)
src = src.replace("\n\ndef sample_frames(", WRAPPER + "\n\ndef sample_frames(", 1)
ast.parse(src)
open(path, "w", encoding="utf-8").write(src)
print("download_cache: applied")
