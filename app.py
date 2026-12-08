"""Small standard-library API and static server for the service usage dashboard."""
from datetime import date, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
import json

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
DATA_FILE = ROOT / "service-usage.json"
NUMERIC_FIELDS = ("requests", "errors", "p95_ms", "cost_usd")


def load_rows():
    with DATA_FILE.open(encoding="utf-8") as source:
        raw = json.load(source)
    if not isinstance(raw, list):
        raise ValueError("Usage dataset must be a JSON array")
    clean = []
    for item in raw:
        if not isinstance(item, dict) or not item.get("service"):
            continue
        try:
            date.fromisoformat(item["date"])
        except (KeyError, TypeError, ValueError):
            continue
        row = dict(item)
        # Service labels are case-insensitive identifiers in this dataset.
        row["service"] = str(row["service"]).strip().lower()
        # Invalid metrics stay null so a bad value cannot distort rollups.
        for field in NUMERIC_FIELDS:
            value = row.get(field)
            if isinstance(value, bool) or not isinstance(value, (int, float)) or value < 0:
                row[field] = None
        clean.append(row)
    return sorted(clean, key=lambda row: (row["date"], row["service"]))


def summary(rows):
    requests = sum(row["requests"] or 0 for row in rows)
    errors = sum(row["errors"] or 0 for row in rows)
    latency_rows = [row for row in rows if row["p95_ms"] is not None and row["requests"] is not None]
    latency_weight = sum(row["requests"] for row in latency_rows)
    weighted_latency = (sum(row["p95_ms"] * row["requests"] for row in latency_rows) / latency_weight
                        if latency_weight else None)
    costs = sum(row["cost_usd"] or 0 for row in rows)
    return {
        "requests": requests,
        "errors": errors,
        "errorRate": errors / requests * 100 if requests else 0,
        "avgP95": weighted_latency,
        "cost": round(costs, 2),
        "records": len(rows),
    }


def filtered_payload(query):
    rows = load_rows()
    service = query.get("service", ["all"])[0]
    start = query.get("from", [""])[0]
    end = query.get("to", [""])[0]
    term = query.get("q", [""])[0].strip().lower()
    known_services = {row["service"] for row in rows}
    if service != "all" and service not in known_services:
        raise ValueError(f"Unknown service: {service}")
    for label, value in (("from", start), ("to", end)):
        if value:
            try:
                date.fromisoformat(value)
            except ValueError as exc:
                raise ValueError(f"Invalid {label} date; expected YYYY-MM-DD") from exc
    if start and end and start > end:
        raise ValueError("Start date must be on or before end date")
    previous_start = ""
    previous_end = ""
    if start and end:
        period_days = (date.fromisoformat(end) - date.fromisoformat(start)).days + 1
        previous_end = (date.fromisoformat(start) - timedelta(days=1)).isoformat()
        previous_start = (date.fromisoformat(previous_end) - timedelta(days=period_days - 1)).isoformat()
    selected = [row for row in rows
                if (service == "all" or row["service"] == service)
                and (not start or row["date"] >= start)
                and (not end or row["date"] <= end)
                and (not term or term in row["service"].lower() or term in str(row.get("region", "")).lower())]
    previous = [row for row in rows
                if (service == "all" or row["service"] == service)
                and (not previous_start or previous_start <= row["date"] <= previous_end)
                and (not term or term in row["service"].lower() or term in str(row.get("region", "")).lower())]
    return {"rows": selected, "summary": summary(selected), "previousSummary": summary(previous),
            "previousRange": {"from": previous_start, "to": previous_end}, "previousRows": previous,
            "services": sorted(known_services), "availableDates": sorted({row["date"] for row in rows})}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/usage":
            try:
                body = json.dumps(filtered_payload(parse_qs(parsed.query))).encode()
            except ValueError as exc:
                body = json.dumps({"error": str(exc)}).encode()
                self.send_response(400)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            except (OSError, json.JSONDecodeError) as exc:
                body = json.dumps({"error": str(exc)}).encode()
                self.send_response(500)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if parsed.path == "/":
            self.path = "/index.html"
        return super().do_GET()

    def log_message(self, fmt, *args):
        # Keep the run output readable while retaining HTTP status diagnostics.
        print(f"{self.log_date_time_string()} {fmt % args}")


if __name__ == "__main__":
    port = int(__import__("os").environ.get("PORT", "3000"))
    print(f"Service usage dashboard: http://localhost:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
