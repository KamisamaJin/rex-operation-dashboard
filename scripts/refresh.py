"""Record the collection outcome so an upstream outage is visible on the report."""
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

root = Path(__file__).resolve().parents[1]
run = subprocess.run([sys.executable, str(root / "scripts/collect_public.py")],
                     cwd=root, capture_output=True, text=True)
status = {"at": datetime.now(timezone.utc).isoformat(), "source": "YouTube",
          "error": run.stderr.strip()[:600] if run.returncode else ""}
path = root / "data/collection-status.json"
temporary = path.with_suffix(".tmp")
temporary.write_text(json.dumps(status, ensure_ascii=False, indent=2) + "\n")
temporary.replace(path)
print(run.stdout or run.stderr)
sys.exit(run.returncode)
