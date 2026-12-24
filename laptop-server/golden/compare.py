"""Compare two captures (default: railway vs laptop) and say PASS/FAIL per video.

    python compare.py railway laptop

Checks: same JSON keys and types (the app reads these), same detector, and that
the numbers the app shows stay within tolerance. CPU vs GPU math differs very
slightly, so exact equality isn't expected.
"""
import json, pathlib, sys

HERE = pathlib.Path(__file__).parent / "out"
TOL = 0.05  # 5% relative tolerance on counts / percentages


def shape(x):
    if isinstance(x, dict):
        return {k: shape(v) for k, v in x.items()}
    if isinstance(x, list):
        return [shape(x[0])] if x else []
    return type(x).__name__ if x is not None else "null"


def close(a, b, tol=TOL):
    if a == b:
        return True
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= tol * max(abs(a), abs(b), 1)
    return False


def shape_diff(a, b, path=""):
    out = []
    if isinstance(a, dict) and isinstance(b, dict):
        for k in set(a) | set(b):
            if k not in a or k not in b:
                out.append(f"{path}.{k} missing on {'A' if k not in a else 'B'}")
            else:
                out += shape_diff(a[k], b[k], f"{path}.{k}")
    elif isinstance(a, list) and isinstance(b, list):
        if a and b:
            out += shape_diff(a[0], b[0], path + "[]")
    elif a != b and "null" not in (a, b) and {a, b} != {"int", "float"}:
        out.append(f"{path}: {a} vs {b}")
    return out


CHECKS = {
    "infer": ["detectionsFound", "trajectories", "totalFrames"],
    "track_full": ["pointsDetected", "framesScanned", "detector", lambda d: len(d.get("trajectories", []))],
    "track_window": ["pointsDetected", "detector", lambda d: len(d.get("trajectories", []))],
    "players": ["detections", "netPct", lambda d: d.get("near", {}).get("netPct"), lambda d: d.get("far", {}).get("netPct")],
}


def main(a="railway", b="laptop"):
    ok_all = True
    for vid in sorted(p.name for p in (HERE / a).iterdir() if p.is_dir()):
        for ep, fields in CHECKS.items():
            fa, fb = HERE / a / vid / f"{ep}.json", HERE / b / vid / f"{ep}.json"
            if not fa.exists() or not fb.exists():
                print(f"SKIP {vid} {ep} (missing file)"); continue
            da, db = json.loads(fa.read_text()), json.loads(fb.read_text())
            problems = shape_diff(shape(da), shape(db))
            for i, f in enumerate(fields):
                va, vb = (f(da), f(db)) if callable(f) else (da.get(f), db.get(f))
                name = f if isinstance(f, str) else f"check{i}"
                if not close(va, vb):
                    problems.append(f"{name}: {va} vs {vb}")
            ok = not problems
            ok_all &= ok
            print(f"{'PASS' if ok else 'FAIL'} {vid} {ep}" + ("" if ok else "\n   - " + "\n   - ".join(problems)))
        ta, tb = HERE / a / vid / "_timings.json", HERE / b / vid / "_timings.json"
        if ta.exists() and tb.exists():
            ja, jb = json.loads(ta.read_text()), json.loads(tb.read_text())
            print("   time (s): " + ", ".join(f"{k} {ja[k]['seconds']}→{jb.get(k, {}).get('seconds')}" for k in ja))
    print("\nOVERALL:", "PASS" if ok_all else "FAIL")
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:3]))
