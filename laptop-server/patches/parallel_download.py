"""Build-time patch: download videos over several connections, with resume.

On some networks (seen twice on 21 Dec 2026, on Wi-Fi and on a phone hotspot)
one HTTP stream from R2 crawls at 25-100 KB/s while everything else on the
laptop is fast, so a 2.56 GB match never finishes downloading. A brief network
drop also killed the whole download ("IncompleteRead") and the job with it.

The video is now fetched as 16 MB byte ranges over DL_PARTS parallel
connections. Each range retries and resumes from where it stopped, so one
slow or dropped connection no longer stalls or kills the job. If the server
doesn't support ranges (or the file is small), it falls back to the original
single-stream download. Same file, same results.

Must run after download_cache.py (it patches _download_video_uncached).
Fails if that function is missing, so the build can't silently skip it.
"""
import ast
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "main.py"
src = open(path, encoding="utf-8").read()

OLD = "def _download_video_uncached(video_url: str) -> str:\n"
NEW = '''DL_PARTS = int(os.getenv("DL_PARTS", "8"))                  # parallel connections
DL_PIECE = int(os.getenv("DL_PIECE_MB", "16")) * 1024 * 1024  # bytes per range request
DL_RETRIES = int(os.getenv("DL_RETRIES", "8"))                # per piece, resuming each time


def _download_video_uncached(video_url: str) -> str:
    """Parallel ranged download with per-piece resume; falls back to the
    original single stream when ranges aren't available."""
    try:
        probe = requests.get(video_url, headers={"Range": "bytes=0-0"}, timeout=(15, 30))
        cr = probe.headers.get("Content-Range", "")
        if probe.status_code != 206 or "/" not in cr or cr.endswith("/*"):
            return _download_video_single(video_url)
        size = int(cr.rsplit("/", 1)[1])
    except Exception as e:
        logger.warning(f"[DOWNLOAD] range probe failed ({e}); single stream")
        return _download_video_single(video_url)
    if size > MAX_DOWNLOAD_BYTES:
        raise ValueError("Video exceeds the size limit")
    if size < 2 * DL_PIECE:
        return _download_video_single(video_url)

    logger.info(f"[INFERENCE] Downloading video ({size / 1e6:.1f} MB, {DL_PARTS} connections) "
                f"from {video_url[:60]}...")
    t0 = time.time()
    os.makedirs(VIDEO_WORK_DIR, exist_ok=True)
    fd, out = tempfile.mkstemp(suffix=".mp4", dir=VIDEO_WORK_DIR)  # on the cache disk: no copy afterwards
    os.ftruncate(fd, size)
    os.close(fd)
    pieces = [(s, min(size, s + DL_PIECE) - 1) for s in range(0, size, DL_PIECE)]
    nxt = {"i": 0}
    guard = threading.Lock()
    failed = []

    def worker():
        sess = requests.Session()
        with open(out, "r+b") as f:
            while not failed:
                with guard:
                    if nxt["i"] >= len(pieces):
                        return
                    start, end = pieces[nxt["i"]]
                    nxt["i"] += 1
                pos, tries = start, 0
                while pos <= end:
                    try:
                        r = sess.get(video_url, headers={"Range": f"bytes={pos}-{end}"},
                                     stream=True, timeout=(15, 60))
                        if r.status_code != 206:
                            raise IOError(f"HTTP {r.status_code} for range")
                        for chunk in r.iter_content(chunk_size=1 << 16):
                            if not chunk:
                                continue
                            f.seek(pos)
                            f.write(chunk)
                            pos += len(chunk)
                    except Exception as e:
                        tries += 1
                        if tries > DL_RETRIES:
                            failed.append(f"bytes {pos}-{end}: {e}")
                            return
                        time.sleep(min(10, 2 ** tries * 0.25))

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(min(DL_PARTS, len(pieces)))]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    if failed:
        os.remove(out)
        raise IOError(f"Video download failed after retries ({failed[0]})")
    took = max(0.001, time.time() - t0)
    logger.info(f"[INFERENCE] Downloaded {size / 1e6:.1f} MB in {took:.0f}s "
                f"({size / 1e6 / took:.1f} MB/s) -> {out}")
    return out


def _download_video_single(video_url: str) -> str:
'''

if src.count(OLD) != 1:
    sys.exit("parallel_download: _download_video_uncached not found (run download_cache first)")
for need in ("MAX_DOWNLOAD_BYTES", "import requests", "import threading", "VIDEO_WORK_DIR = "):
    if need not in src:
        sys.exit(f"parallel_download: missing {need}, patch not applied")
src = src.replace(OLD, NEW)
ast.parse(src)
open(path, "w", encoding="utf-8").write(src)
print("parallel_download: applied")
