"""Save successful YouTube channels and report each channel's freshness."""
import json
import sys
from datetime import datetime, timezone

from collect_public import DEFAULT_CHANNELS, ROOT, collect, write_snapshot


def previous_successes():
    successes = {}
    for path in sorted((ROOT / "data" / "public").glob("youtube-*.json"), reverse=True):
        snapshot = json.loads(path.read_text(encoding="utf-8"))
        for account in snapshot.get("accounts", []):
            successes.setdefault(account["id"], snapshot["observed_at"])
    return successes


def main():
    checks = []
    previous = {}
    saved = False
    try:
        previous = previous_successes()
        snapshot = collect(DEFAULT_CHANNELS, "韩国", checks=checks)
        if snapshot["accounts"]:
            path = write_snapshot(snapshot, ROOT / "data" / "public")
            saved = True
            print(f"{path.name}: {len(snapshot['posts'])} videos from {len(snapshot['accounts'])} channels.")
        for check in checks:
            check["last_success"] = snapshot["observed_at"] if check["ok"] else previous.get(check["id"])
            if not check["ok"]:
                print(f"{check['brand']} / YouTube: {check['reason']}", file=sys.stderr)
        failures = [check for check in checks if not check["ok"]]
        error = f"{len(failures)} / {len(checks)} 个频道未更新" if failures else ""
    except (OSError, ValueError, KeyError, TypeError) as exc:
        error = "YouTube 采集未完成 · " + str(exc)[:160]
        print(error, file=sys.stderr)
        for check in checks:
            if check["ok"] and not saved:
                check.update(ok=False, reason="本轮快照保存失败", last_success=previous.get(check["id"]))
    status = dict(at=datetime.now(timezone.utc).isoformat(), source="YouTube", error=error, checks=checks)
    path = ROOT / "data" / "collection-status.json"
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(status, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)
    return 1 if error else 0


if __name__ == "__main__":
    sys.exit(main())
