"""Generate a Markdown report of site access statistics from Firestore."""

from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timezone
import html
import ipaddress
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
PROJECT = "personalexperiments01"
FIRESTORE_BASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
IP_API_BATCH_URL = "http://ip-api.com/batch?fields=status,query,country,countryCode"
DEFAULT_OUTPUT = ROOT / "tmp" / "site-access-report.md"
DEFAULT_IP_CACHE = ROOT / "tmp" / "ip-country-cache.json"
BATCH_SIZE = 100


def get_access_token() -> str:
    gcloud = shutil.which("gcloud")
    if not gcloud:
        raise SystemExit("The gcloud CLI was not found. Install the Google Cloud SDK and ensure gcloud is on PATH.")
    for args in (
        ["auth", "print-access-token"],
        ["auth", "application-default", "print-access-token"],
    ):
        try:
            out = subprocess.check_output(
                [gcloud, *args],
                cwd=ROOT,
                text=True,
                stderr=subprocess.DEVNULL,
            ).strip()
            if out:
                return out
        except subprocess.CalledProcessError:
            continue
    raise SystemExit("Could not obtain a Google Cloud access token. Run `gcloud auth login`.")


def firestore_get(url: str, token: str) -> dict:
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {token}",
            "x-goog-user-project": PROJECT,
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_site_access(token: str) -> list[dict]:
    """Fetch all access events from Firestore SiteAccess/<host>/browsers/<browserId>.

    Returns a list of dicts: ``{"app": str, "browser": str, "ip": str, "at": str | None}``.
    """
    events: list[dict] = []
    app_docs: list[dict] = []
    page_token: str | None = None
    while True:
        url = f"{FIRESTORE_BASE}/SiteAccess?pageSize=200"
        if page_token:
            url += f"&pageToken={urllib.parse.quote(page_token)}"
        data = firestore_get(url, token)
        app_docs.extend(data.get("documents", []))
        page_token = data.get("nextPageToken")
        if not page_token:
            break

    for app_doc in app_docs:
        app_host = app_doc["name"].rsplit("/", 1)[-1]
        encoded_host = urllib.parse.quote(app_host, safe="")
        b_token: str | None = None
        while True:
            b_url = f"{FIRESTORE_BASE}/SiteAccess/{encoded_host}/browsers?pageSize=300"
            if b_token:
                b_url += f"&pageToken={urllib.parse.quote(b_token)}"
            b_data = firestore_get(b_url, token)
            for b_doc in b_data.get("documents", []):
                browser_id = b_doc["name"].rsplit("/", 1)[-1]
                accesses = (
                    b_doc.get("fields", {})
                    .get("accesses", {})
                    .get("arrayValue", {})
                    .get("values", [])
                )
                for item in accesses:
                    fields = item.get("mapValue", {}).get("fields", {})
                    ip = fields.get("ip", {}).get("stringValue") or "unknown"
                    at = fields.get("at", {}).get("timestampValue")
                    events.append({"app": app_host, "browser": browser_id, "ip": ip.strip(), "at": at})
            b_token = b_data.get("nextPageToken")
            if not b_token:
                break
    return events


COUNTRY_ALIASES = {
    "The Netherlands": "Netherlands",
}


def normalize_country_name(name: str) -> str:
    clean = str(name).strip()
    return COUNTRY_ALIASES.get(clean, clean or "Unknown")


def classify_non_public_ip(ip: str) -> str | None:
    if not ip or ip.lower() == "unknown":
        return "Unknown"
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return "Unknown"
    if not addr.is_global:
        return "Local / Private"
    return None


def load_ip_cache(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {str(k): str(v) for k, v in data.items()}
    except (OSError, json.JSONDecodeError):
        pass
    return {}


def save_ip_cache(path: Path, cache: dict[str, str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(cache, indent=2, sort_keys=True), encoding="utf-8")


def lookup_ip_batch(ips: list[str]) -> dict[str, str]:
    payload = json.dumps(ips).encode("utf-8")
    req = urllib.request.Request(
        IP_API_BATCH_URL,
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": "portfolio-stats-report/1.0"},
        method="POST",
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                rows = json.loads(resp.read().decode("utf-8"))
            out: dict[str, str] = {}
            for row in rows:
                q = row.get("query")
                if not q:
                    continue
                if row.get("status") == "success" and row.get("country"):
                    out[q] = normalize_country_name(row["country"])
                else:
                    out[q] = "Unknown"
            return out
        except urllib.error.HTTPError as err:
            if err.code == 429 and attempt < 2:
                time.sleep(5)
                continue
            return {ip: "Unknown" for ip in ips}
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            if attempt < 2:
                time.sleep(1.5)
                continue
            return {ip: "Unknown" for ip in ips}
    return {ip: "Unknown" for ip in ips}


def resolve_countries(
    ips: set[str],
    cache_path: Path | None = DEFAULT_IP_CACHE,
    use_cache: bool = True,
    batch_lookup=lookup_ip_batch,
) -> dict[str, str]:
    cache = load_ip_cache(cache_path) if (use_cache and cache_path) else {}
    resolved: dict[str, str] = {}
    to_query: list[str] = []

    for ip in sorted(ips):
        special = classify_non_public_ip(ip)
        if special is not None:
            resolved[ip] = special
        elif ip in cache:
            resolved[ip] = normalize_country_name(cache[ip])
        else:
            to_query.append(ip)

    if to_query:
        for idx in range(0, len(to_query), BATCH_SIZE):
            batch = to_query[idx : idx + BATCH_SIZE]
            batch_res = batch_lookup(batch)
            for ip in batch:
                country = batch_res.get(ip, "Unknown")
                resolved[ip] = country
                if country != "Unknown":
                    cache[ip] = country
            if idx + BATCH_SIZE < len(to_query):
                time.sleep(0.25)
        if cache_path:
            save_ip_cache(cache_path, cache)

    return resolved


def aggregate_stats(events: list[dict], ip_countries: dict[str, str]) -> dict:
    total_visits = len(events)
    total_browsers: set[str] = set()

    app_visits: dict[str, int] = defaultdict(int)
    app_browsers: dict[str, set[str]] = defaultdict(set)

    country_visits: dict[str, int] = defaultdict(int)
    country_browsers: dict[str, set[str]] = defaultdict(set)

    app_country_visits: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    app_country_browsers: dict[str, dict[str, set[str]]] = defaultdict(lambda: defaultdict(set))

    for ev in events:
        app = ev["app"]
        browser = ev["browser"]
        country = ip_countries.get(ev.get("ip", ""), "Unknown")

        total_browsers.add(browser)
        app_visits[app] += 1
        app_browsers[app].add(browser)

        country_visits[country] += 1
        country_browsers[country].add(browser)

        app_country_visits[app][country] += 1
        app_country_browsers[app][country].add(browser)

    by_app = sorted(
        (
            {"app": app, "visits": visits, "browsers": len(app_browsers[app])}
            for app, visits in app_visits.items()
        ),
        key=lambda r: (-r["visits"], -r["browsers"], r["app"]),
    )

    by_country = sorted(
        (
            {"country": country, "visits": visits, "browsers": len(country_browsers[country])}
            for country, visits in country_visits.items()
        ),
        key=lambda r: (-r["visits"], -r["browsers"], r["country"]),
    )

    by_app_country: list[dict] = []
    for row in by_app:
        app = row["app"]
        countries = sorted(
            (
                {
                    "country": country,
                    "visits": visits,
                    "browsers": len(app_country_browsers[app][country]),
                }
                for country, visits in app_country_visits[app].items()
            ),
            key=lambda r: (-r["visits"], -r["browsers"], r["country"]),
        )
        by_app_country.append(
            {
                "app": app,
                "visits": row["visits"],
                "browsers": row["browsers"],
                "countries": countries,
            }
        )

    return {
        "total_visits": total_visits,
        "total_browsers": len(total_browsers),
        "by_app": by_app,
        "by_country": by_country,
        "by_app_country": by_app_country,
    }


def _md_escape(text: str) -> str:
    return str(text).replace("|", "\\|")


def render_markdown(stats: dict, generated_at: datetime | None = None) -> str:
    ts = (generated_at or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    lines: list[str] = [
        "# Site Access Statistics Report",
        "",
        f"_Generated: {ts}_",
        "",
        "## Overall Summary",
        "",
        "| Metric | Count |",
        "| --- | ---: |",
        f"| Total visits | {stats['total_visits']:,} |",
        f"| Total individual browsers | {stats['total_browsers']:,} |",
        "",
        "## Visits and Individual Browsers by App",
        "",
        "| App | Visits | Individual Browsers |",
        "| --- | ---: | ---: |",
    ]
    if stats["by_app"]:
        for row in stats["by_app"]:
            lines.append(f"| `{_md_escape(row['app'])}` | {row['visits']:,} | {row['browsers']:,} |")
    else:
        lines.append("| _(none)_ | 0 | 0 |")

    lines.extend([
        "",
        "## Visits and Individual Browsers by Country",
        "",
        "| Country | Visits | Individual Browsers |",
        "| --- | ---: | ---: |",
    ])
    if stats["by_country"]:
        for row in stats["by_country"]:
            lines.append(f"| {_md_escape(row['country'])} | {row['visits']:,} | {row['browsers']:,} |")
    else:
        lines.append("| _(none)_ | 0 | 0 |")

    lines.extend([
        "",
        "## Visits and Individual Browsers by Country per App",
        "",
    ])
    if stats["by_app_country"]:
        for app_entry in stats["by_app_country"]:
            lines.extend([
                f"### `{_md_escape(app_entry['app'])}`",
                "",
                "| Country | Visits | Individual Browsers |",
                "| --- | ---: | ---: |",
            ])
            for crow in app_entry["countries"]:
                lines.append(f"| {_md_escape(crow['country'])} | {crow['visits']:,} | {crow['browsers']:,} |")
            lines.append("")
    else:
        lines.append("_(No app visits recorded.)_")
        lines.append("")

    return "\n".join(lines)


def render_html(stats: dict, generated_at: datetime | None = None) -> str:
    ts = (generated_at or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    def table_rows(rows: list[dict], key: str, code_key: bool = False) -> str:
        if not rows:
            return '<tr><td class="muted">(none)</td><td class="num">0</td><td class="num">0</td></tr>'
        parts = []
        for row in rows:
            label = html.escape(str(row[key]))
            label_html = f"<code>{label}</code>" if code_key else label
            parts.append(
                f'<tr><td>{label_html}</td><td class="num">{row["visits"]:,}</td>'
                f'<td class="num">{row["browsers"]:,}</td></tr>'
            )
        return "\n".join(parts)

    per_app_blocks: list[str] = []
    if stats["by_app_country"]:
        for app_entry in stats["by_app_country"]:
            app_label = html.escape(str(app_entry["app"]))
            per_app_blocks.append(
                f"""<section class="app-block">
  <h3><code>{app_label}</code> <span class="sub">({app_entry["visits"]:,} visits · {app_entry["browsers"]:,} browsers)</span></h3>
  <table>
    <thead><tr><th>Country</th><th class="num">Visits</th><th class="num">Individual Browsers</th></tr></thead>
    <tbody>
      {table_rows(app_entry["countries"], "country")}
    </tbody>
  </table>
</section>"""
            )
    else:
        per_app_blocks.append('<p class="muted">(No app visits recorded.)</p>')

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Site Access Statistics Report</title>
  <style>
    @page {{ size: A4; margin: 16mm 14mm; }}
    * {{ box-sizing: border-box; }}
    body {{
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      font-size: 10.5pt;
      line-height: 1.45;
      margin: 0;
    }}
    h1 {{ font-size: 18pt; margin: 0 0 4px; color: #0f172a; }}
    .meta {{ color: #475569; font-size: 9.5pt; margin: 0 0 18px; }}
    h2 {{
      font-size: 13pt;
      margin: 22px 0 8px;
      padding-bottom: 4px;
      border-bottom: 1.5px solid #cbd5e1;
      color: #1e293b;
      break-after: avoid;
    }}
    h3 {{ font-size: 10.5pt; margin: 0 0 6px; color: #0f172a; break-after: avoid; }}
    .sub {{ font-weight: 400; color: #64748b; font-size: 9pt; }}
    code {{
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 9.5pt;
      background: #f1f5f9;
      padding: 1px 5px;
      border-radius: 4px;
    }}
    table {{
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      font-variant-numeric: tabular-nums;
    }}
    th, td {{
      padding: 6px 10px;
      border-bottom: 1px solid #e2e8f0;
      text-align: left;
    }}
    thead th {{
      background: #f1f5f9;
      font-weight: 600;
      color: #334155;
      border-bottom: 1.5px solid #cbd5e1;
    }}
    tbody tr:nth-child(even) {{ background: #f8fafc; }}
    .num {{ text-align: right; white-space: nowrap; }}
    .muted {{ color: #64748b; font-style: italic; }}
    .app-block {{
      margin: 12px 0 16px;
      break-inside: avoid;
      page-break-inside: avoid;
    }}
  </style>
</head>
<body>
  <h1>Site Access Statistics Report</h1>
  <p class="meta">Generated: {html.escape(ts)}</p>

  <h2>Overall Summary</h2>
  <table>
    <thead><tr><th>Metric</th><th class="num">Count</th></tr></thead>
    <tbody>
      <tr><td>Total visits</td><td class="num">{stats["total_visits"]:,}</td></tr>
      <tr><td>Total individual browsers</td><td class="num">{stats["total_browsers"]:,}</td></tr>
    </tbody>
  </table>

  <h2>Visits and Individual Browsers by App</h2>
  <table>
    <thead><tr><th>App</th><th class="num">Visits</th><th class="num">Individual Browsers</th></tr></thead>
    <tbody>
      {table_rows(stats["by_app"], "app", code_key=True)}
    </tbody>
  </table>

  <h2>Visits and Individual Browsers by Country</h2>
  <table>
    <thead><tr><th>Country</th><th class="num">Visits</th><th class="num">Individual Browsers</th></tr></thead>
    <tbody>
      {table_rows(stats["by_country"], "country")}
    </tbody>
  </table>

  <h2>Visits and Individual Browsers by Country per App</h2>
  {"".join(per_app_blocks)}
</body>
</html>
"""


def find_browser_executable() -> str:
    for name in ("chrome", "google-chrome", "chromium", "chromium-browser", "msedge"):
        found = shutil.which(name)
        if found:
            return found

    candidates = [
        Path(os.environ.get("PROGRAMFILES", r"C:\Program Files")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("PROGRAMFILES", r"C:\Program Files")) / "Microsoft/Edge/Application/msedge.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")) / "Microsoft/Edge/Application/msedge.exe",
        Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
        Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
    ]
    for path in candidates:
        if path.is_file():
            return str(path)
    raise SystemExit("Could not find Chrome or Edge to render PDF. Install Chrome/Edge or ensure it is on PATH.")


def write_pdf(html_content: str, pdf_path: Path) -> None:
    browser = find_browser_executable()
    pdf_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="stats-pdf-") as tmp_dir:
        html_path = Path(tmp_dir) / "report.html"
        html_path.write_text(html_content, encoding="utf-8")
        subprocess.run(
            [
                browser,
                "--headless=new",
                "--disable-gpu",
                "--no-pdf-header-footer",
                f"--print-to-pdf={pdf_path.resolve()}",
                html_path.resolve().as_uri(),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    if not pdf_path.is_file() or pdf_path.stat().st_size == 0:
        raise SystemExit(f"PDF rendering failed: {pdf_path} was not created.")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate a Markdown (and optional PDF) report of site access stats from Firestore.")
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help=f"Output file path (default: {DEFAULT_OUTPUT.relative_to(ROOT)})",
    )
    parser.add_argument(
        "--pdf",
        action="store_true",
        help="Also generate a styled PDF version alongside the Markdown report (or directly if --output ends with .pdf).",
    )
    parser.add_argument(
        "--no-cache",
        action="store_true",
        help="Re-query IP geolocation instead of using the local IP-to-country cache.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    token = get_access_token()
    events = fetch_site_access(token)
    unique_ips = {ev["ip"] for ev in events}
    ip_countries = resolve_countries(unique_ips, cache_path=DEFAULT_IP_CACHE, use_cache=not args.no_cache)
    stats = aggregate_stats(events, ip_countries)
    now = datetime.now(timezone.utc)

    out_path = args.output if args.output.is_absolute() else (ROOT / args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    outputs: list[Path] = []
    if out_path.suffix.lower() == ".pdf":
        write_pdf(render_html(stats, generated_at=now), out_path)
        outputs.append(out_path)
    else:
        out_path.write_text(render_markdown(stats, generated_at=now), encoding="utf-8")
        outputs.append(out_path)
        if args.pdf:
            pdf_path = out_path.with_suffix(".pdf")
            write_pdf(render_html(stats, generated_at=now), pdf_path)
            outputs.append(pdf_path)

    written = ", ".join(str(p) for p in outputs)
    print(
        f"Wrote {written} ({stats['total_visits']:,} visits, "
        f"{stats['total_browsers']:,} individual browsers across {len(stats['by_app'])} apps)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
