"""Prepare offline road geometry and auditable statutory speed limits.

Consumes official snapshots in ignored tmp/:
- SSO consolidated schedules: tmp/speed-schedules-whole.html (or legacy tmp/speed-schedule-1..6.html)
- LTA Lamp Post GeoJSON: tmp/lamp-posts.geojson (optional; enables lamp-post boundary resolution)
- LTA Road Section Line geometry: tmp/RoadSectionLine_Sep2026.zip + tmp/road-codes.xlsx
  (requires optional pyshp + pyproj in tmp/roadtools), or the frozen WGS84 base snapshot
  tmp/road-geometry-sep2026.json.

Use --publish to emit sites/speedlimit/static/network.mjs plus coverage/resolved metadata.
"""
from collections import Counter, defaultdict, deque
import argparse
from html.parser import HTMLParser
import heapq
import hashlib
import io
import json
import math
from pathlib import Path
import re
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
TMP = ROOT / "tmp"
LIMITS = {1: 30, 2: 40, 3: 60, 4: 70, 5: 80, 6: 90}

# Legacy RoadSectionLine aliases that form continuous expressway corridors.
CORRIDOR_ALIASES = {
    "PAN ISLAND EXPRESSWAY": [
        "PAN ISLAND EXPRESSWAY",
        "PAYA LEBAR WAY",
        "JALAN KOLAM AYER",
        "JALAN TOA PAYOH",
    ],
}

# Single shared-corridor feature IDs where RoadSectionLine labels a short expressway overlap
# under the intersecting expressway's road code (e.g. PIE/KJE overlap fid 10587).
CORRIDOR_BRIDGE_FIDS = {
    "PAN ISLAND EXPRESSWAY": {10587},
}

# Road-specific lamp-post aliases where the statutory post at an interchange shares a code
# with a nearby intersecting expressway's slip-road lamp post.
ROAD_LP_ALIASES = {
    ("BUKIT TIMAH EXPRESSWAY", "2L3"): ("road_end", "south"),
}

# Statutory schedule landmark aliases whose endpoints map cleanly to RoadSectionLine.
ENDPOINT_ALIASES = {
    "NEWTON CIRCUS": ("road", "NEWTON ROAD"),
    "THE CENTRAL EXPRESSWAY FLYOVER": ("road", "CENTRAL EXPRESSWAY"),
    "CENTRAL EXPRESSWAY FLYOVER": ("road", "CENTRAL EXPRESSWAY"),
    "ITS WESTERN END OF AIRPORT BOULEVARD": ("road_end", "east"),
    "ITS 26.5 KILOMETRE POST": ("road_end", "west"),
}

# Approximate reference coordinates for directional schedule wording ("in the direction towards ...").
DIRECTION_TARGETS = {
    "EAST COAST PARKWAY": (103.980, 1.337),
    "CHANGI AIRPORT": (103.990, 1.350),
    "AYER RAJAH EXPRESSWAY": (103.650, 1.320),
    "TUAS": (103.635, 1.325),
    "TUAS CHECKPOINT": (103.635, 1.348),
    "WOODLANDS CHECKPOINT": (103.769, 1.445),
    "PAN ISLAND EXPRESSWAY": (103.780, 1.345),
    "SELETAR EXPRESSWAY": (103.858, 1.391),
    "CENTRAL EXPRESSWAY": (103.858, 1.391),
    "BUKIT TIMAH EXPRESSWAY": (103.775, 1.425),
    "CITY": (103.850, 1.285),
    "SENTOSA GATEWAY TUNNEL": (103.821, 1.264),
    "SUNGEI TENGAH ROAD": (103.715, 1.385),
    "LIM CHU KANG ROAD": (103.702, 1.380),
    "UPPER SERANGOON ROAD": (103.898, 1.381),
    "KALLANG PAYA LEBAR EXPRESSWAY": (103.890, 1.375),
    "SELETAR AND TAMPINES EXPRESSWAY": (103.875, 1.402),
    "YISHUN AVENUE 1": (103.850, 1.418),
    "SINGAPORE SPORTS HUB": (103.874, 1.304),
    "KALLANG AIRPORT WAY": (103.880, 1.307),
}


def normalize(text):
    return " ".join(
        text.upper()
        .replace("\u2011", "-")
        .replace("\u2013", "-")
        .replace("\u2014", "-")
        .replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .replace("\xa0", " ")
        .split()
    )


def norm_lp(value):
    return re.sub(r"\s+", "", str(value or "").upper())


def dist_m(a, b):
    rad = math.pi / 180
    x = (b[0] - a[0]) * rad * math.cos((a[1] + b[1]) / 2 * rad)
    y = (b[1] - a[1]) * rad
    return math.hypot(x, y) * 6371000


def point_segment_project(pt, a, b):
    """Return (distance_m, t in [0,1], projected_lonlat)."""
    rad = math.pi / 180
    m_per_deg = math.pi * 6371000 / 180
    sx = m_per_deg * math.cos(pt[1] * rad)
    dx = (b[0] - a[0]) * sx
    dy = (b[1] - a[1]) * m_per_deg
    px = (pt[0] - a[0]) * sx
    py = (pt[1] - a[1]) * m_per_deg
    l2 = dx * dx + dy * dy
    t = max(0.0, min(1.0, (px * dx + py * dy) / l2)) if l2 > 0 else 0.0
    d = math.hypot(px - t * dx, py - t * dy)
    proj = (round(a[0] + t * (b[0] - a[0]), 7), round(a[1] + t * (b[1] - a[1]), 7))
    return d, t, proj


def point_polyline_project(pt, pts):
    best = (float("inf"), 0, 0.0, tuple(pts[0]))
    for i in range(1, len(pts)):
        d, t, proj = point_segment_project(pt, pts[i - 1], pts[i])
        if d < best[0]:
            best = (d, i - 1, t, proj)
    return best


class _HtmlNode:
    __slots__ = ("tag", "attrs", "children", "parent")

    def __init__(self, tag, attrs, parent=None):
        self.tag = tag
        self.attrs = dict(attrs)
        self.children = []
        self.parent = parent

    def get_text(self):
        return " ".join(
            " ".join(c if isinstance(c, str) else c.get_text() for c in self.children).split()
        )


_VOID_TAGS = {
    "meta", "link", "br", "hr", "img", "input", "area",
    "base", "col", "embed", "param", "source", "track", "wbr",
}


class _HtmlBuilder(HTMLParser):
    def __init__(self):
        super().__init__()
        self.root = _HtmlNode("root", [])
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        node = _HtmlNode(tag, attrs, self.cur)
        self.cur.children.append(node)
        if tag not in _VOID_TAGS:
            self.cur = node

    def handle_endtag(self, tag):
        p = self.cur
        while p is not None and p.tag != tag:
            p = p.parent
        if p is not None and p.parent is not None:
            self.cur = p.parent

    def handle_data(self, data):
        self.cur.children.append(data)


def _walk(node):
    yield node
    for child in node.children:
        if isinstance(child, _HtmlNode):
            yield from _walk(child)


def road_names(path):
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    names = {}
    with zipfile.ZipFile(path) as archive:
        strings = ["".join(item.itertext()) for item in ET.fromstring(
            archive.read("xl/sharedStrings.xml")).findall("s:si", ns)]
        for name in archive.namelist():
            if not re.fullmatch(r"xl/worksheets/sheet\d+\.xml", name):
                continue
            for row in ET.fromstring(archive.read(name)).findall(".//s:row", ns):
                cells = {}
                for cell in row.findall("s:c", ns):
                    value = cell.find("s:v", ns)
                    value = value.text if value is not None else ""
                    cells[re.sub(r"\d", "", cell.get("r"))] = (
                        strings[int(value)] if cell.get("t") == "s" and value else value)
                code, label = cells.get("E", ""), cells.get("I", "")
                if re.fullmatch(r"[A-Z]{3}\d{2}[A-Z]", code) and label:
                    names[code] = normalize(label)
    return names


def _parse_schedule_div(div_node, sc_num, lookup):
    limit = LIMITS[sc_num]
    rules = []
    for group in _walk(div_node):
        if group.tag != "td" or "sGrptbl" not in (group.attrs.get("class") or "").split():
            continue
        rows = []
        for row in _walk(group):
            if row.tag == "tr" and "id" in row.attrs and row.attrs["id"].count("-tr-") == 1:
                anc = row.parent
                while anc and not (anc.tag == "td" and "sGrptbl" in (anc.attrs.get("class") or "").split()):
                    anc = anc.parent
                if anc is group:
                    rows.append(row)
        entries = []
        for row in rows:
            text = row.get_text()
            if re.match(r"^\(\s*[a-z]\s*\)", text) and entries:
                entries[-1][1] += " " + text
            else:
                entries.append([row.attrs["id"], text])
        context = None
        if sc_num == 2 and "S2-oc1-ta-" not in (group.attrs.get("id") or ""):
            context = entries.pop(0)[1] if entries else None
        for identity, text in entries:
            if "Deleted by" in text:
                continue
            normalized = normalize(text)
            primary = next(
                (label for label in lookup
                 if normalized == label + "."
                 or normalized.startswith(label + " ")
                 or normalized.startswith(label + "-")),
                None,
            )
            kind = (
                "estate" if context
                else "whole" if primary and normalized.rstrip(".") == primary
                else "partial"
            )
            rules.append({
                "id": identity,
                "limit": limit,
                "road": primary,
                "scope": kind,
                "context": context,
                "description": text,
                "source": f"https://sso.agc.gov.sg/SL/RTA1961-N6?ProvIds=Sc{sc_num}-",
            })
    return rules


def legal_rules(names):
    """Parse Schedules 1-6 from tmp/speed-schedules-whole.html or tmp/speed-schedule-1..6.html."""
    lookup = sorted(set(names.values()), key=len, reverse=True)
    whole_path = TMP / "speed-schedules-whole.html"
    rules = []
    source_files = []
    effective_date = "2026-01-01"

    if whole_path.exists():
        raw = whole_path.read_text(encoding="utf-8", errors="replace")
        source_files.append(whole_path)
        if "920/2026" in raw:
            effective_date = "2026-12-17"
        builder = _HtmlBuilder()
        builder.feed(raw)
        seen = set()
        for node in _walk(builder.root):
            if node.tag == "div" and "schedule" in (node.attrs.get("class") or "").split():
                sc_num = next(
                    (int(m.group(1)) for sub in _walk(node)
                     if (m := re.fullmatch(r"Sc([1-6])-", sub.attrs.get("id") or ""))),
                    None,
                )
                if sc_num is None or sc_num in seen:
                    continue
                seen.add(sc_num)
                rules.extend(_parse_schedule_div(node, sc_num, lookup))
        missing = sorted(set(LIMITS) - seen)
        if missing:
            raise ValueError(f"Schedules missing from {whole_path.name}: {missing}")
        return rules, source_files, effective_date

    for number in LIMITS:
        path = TMP / f"speed-schedule-{number}.html"
        source_files.append(path)
        builder = _HtmlBuilder()
        builder.feed(path.read_text(encoding="utf-8", errors="replace"))
        schedule = next(
            (n for n in _walk(builder.root)
             if n.tag == "div" and "schedule" in (n.attrs.get("class") or "").split()
             and any((sub.attrs.get("id") or "") == f"Sc{number}-" for sub in _walk(n))),
            None,
        )
        if schedule is None:
            raise ValueError(f"Schedule {number} missing from {path.name}")
        rules.extend(_parse_schedule_div(schedule, number, lookup))
    return rules, source_files, effective_date


def geometry(path, names):
    from pyproj import Transformer
    import shapefile

    with zipfile.ZipFile(path) as archive:
        get = lambda suffix: io.BytesIO(archive.read(next(
            name for name in archive.namelist() if name.lower().endswith(suffix))))
        reader = shapefile.Reader(shp=get(".shp"), dbf=get(".dbf"))
        to_gps = Transformer.from_crs("EPSG:3414", "EPSG:4326", always_xy=True)
        result = []
        for identity, item in enumerate(reader.iterShapeRecords()):
            code = item.record["RD_CD"]
            points = [[round(x, 7), round(y, 7)] for x, y in
                      to_gps.itransform(item.shape.points)]
            offsets = list(item.shape.parts) + [len(points)]
            for start, end in zip(offsets, offsets[1:]):
                result.append({"id": identity, "roadCode": code,
                               "name": names.get(code), "points": points[start:end]})
    return result


def load_base_geometry():
    """Load road geometry + name map from shapefile zip if available, else frozen WGS84 snapshot."""
    zip_path = TMP / "RoadSectionLine_Sep2026.zip"
    xlsx_path = TMP / "road-codes.xlsx"
    if zip_path.exists() and xlsx_path.exists():
        names = road_names(xlsx_path)
        roads = geometry(zip_path, names)
        return roads, names, [xlsx_path, zip_path]
    snap_path = TMP / "road-geometry-sep2026.json"
    if not snap_path.exists():
        raise FileNotFoundError(
            "Provide tmp/RoadSectionLine_Sep2026.zip + tmp/road-codes.xlsx or tmp/road-geometry-sep2026.json"
        )
    snap = json.loads(snap_path.read_text(encoding="utf-8"))
    identities = snap["identities"]
    names = {code: name for code, name in identities if name}
    roads = []
    for ridx, _, fid, pts in snap["features"]:
        code, name = identities[ridx]
        roads.append({"id": fid, "roadCode": code, "name": name, "points": pts})
    return roads, names, [snap_path]


def load_lamp_posts(path=None):
    lp_path = path or (TMP / "lamp-posts.geojson")
    if not lp_path.exists():
        return []
    doc = json.loads(lp_path.read_bytes())
    posts = []
    for feature in doc["features"]:
        num = norm_lp(feature["properties"].get("LAMPPOST_NUM"))
        if not num:
            continue
        lon, lat = feature["geometry"]["coordinates"][:2]
        posts.append((num, (round(lon, 7), round(lat, 7))))
    return posts


def _split_clauses(rule):
    text = normalize(rule["description"])
    sub_parts = re.split(r"\(\s*[A-Z]\s*\)", text)
    if len(sub_parts) > 1:
        header = sub_parts[0]
        has_header_between = bool(re.search(r"BETWEEN\s*-?\s*$", header))
        out = []
        for cl in sub_parts[1:]:
            cl = re.sub(r";?\s*AND$", "", cl.strip(" ;.")).strip(" ;.")
            if has_header_between and not cl.startswith("BETWEEN "):
                cl = "BETWEEN " + cl
            out.append(cl)
        return out
    return [text.strip(" .")]


def _parse_endpoint(raw, known_roads):
    s = raw.strip(" ,;.")
    s = re.sub(
        r"^(?:THE\s+)?(?:JUNCTION\s+(?:OF|WITH)|ITS\s+JUNCTION\s+WITH|ITS\s+INTERCHANGE\s+WITH|THE\s+INTERCHANGE\s+WITH)\s+",
        "",
        s,
    )
    if s in ENDPOINT_ALIASES:
        return ENDPOINT_ALIASES[s]
    m = re.search(r"LAMP\s+POST\s+NO\.?\s*([A-Z0-9/\-\(\)\s]+?)$", s)
    if m:
        return ("lamp_post", m.group(1).strip())
    if s in known_roads:
        return ("road", s)
    s2 = re.sub(r"^THE\s+", "", s)
    if s2 in known_roads:
        return ("road", s2)
    return ("unknown", s)


def _split_and_graph(feats, split_points):
    """Split road polylines at projected boundary points (within 60 m) and build a corridor graph."""
    sub_feats = []
    for feat in feats:
        pts = [tuple(p) for p in feat["points"]]
        cuts = []
        for sp in split_points:
            d, seg_i, t, proj = point_polyline_project(sp, pts)
            if d <= 60.0:
                cuts.append((seg_i, t, proj))
        if not cuts:
            sub_feats.append({"parent": feat, "points": pts})
            continue
        cuts.sort(key=lambda c: (c[0], c[1]))
        cur_pts = [pts[0]]
        cut_idx = 0
        for seg_i in range(len(pts) - 1):
            b = pts[seg_i + 1]
            while cut_idx < len(cuts) and cuts[cut_idx][0] == seg_i:
                _, _, proj = cuts[cut_idx]
                cut_idx += 1
                if dist_m(cur_pts[-1], proj) > 1.0:
                    cur_pts.append(proj)
                if len(cur_pts) >= 2:
                    sub_feats.append({"parent": feat, "points": cur_pts})
                cur_pts = [proj]
            if dist_m(cur_pts[-1], b) > 0.5:
                cur_pts.append(b)
        if len(cur_pts) >= 2:
            sub_feats.append({"parent": feat, "points": cur_pts})

    adj = defaultdict(list)
    endpoints = []
    for idx, sf in enumerate(sub_feats):
        pts = sf["points"]
        length = sum(dist_m(pts[i - 1], pts[i]) for i in range(1, len(pts)))
        u, v = pts[0], pts[-1]
        adj[u].append((v, length, idx, 1))
        adj[v].append((u, length, idx, -1))
        endpoints.append(u)
        endpoints.append(v)

    uniq_nodes = list(set(endpoints))
    grid = defaultdict(list)
    for node in uniq_nodes:
        grid[(math.floor(node[0] / 0.001), math.floor(node[1] / 0.001))].append(node)
    for node in uniq_nodes:
        cx, cy = math.floor(node[0] / 0.001), math.floor(node[1] / 0.001)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for other in grid.get((cx + dx, cy + dy), []):
                    if other != node:
                        d = dist_m(node, other)
                        if d <= 45.0:
                            adj[node].append((other, d + 0.1, None, 0))
    return sub_feats, adj, uniq_nodes


def _shortest_corridor(adj, uniq_nodes, p_start, p_end):
    s_node = min(uniq_nodes, key=lambda n: dist_m(n, p_start))
    e_node = min(uniq_nodes, key=lambda n: dist_m(n, p_end))
    if dist_m(s_node, p_start) > 120.0 or dist_m(e_node, p_end) > 120.0 or s_node == e_node:
        return None
    pq = [(0.0, s_node)]
    best = {s_node: 0.0}
    prev = {}
    while pq:
        d, u = heapq.heappop(pq)
        if d > best.get(u, float("inf")):
            continue
        if u == e_node:
            break
        for v, w, sf_idx, orient in adj[u]:
            nd = d + w
            if nd < best.get(v, float("inf")):
                best[v] = nd
                prev[v] = (u, sf_idx, orient)
                heapq.heappush(pq, (nd, v))
    if e_node not in prev:
        return None
    path = []
    cur = e_node
    while cur != s_node:
        u, sf_idx, orient = prev[cur]
        if sf_idx is not None:
            path.append((sf_idx, orient))
        cur = u
    path.reverse()
    return path


def resolve_statutory_segments(roads, rules, lamp_posts=None):
    """Resolve partial, lamp-post, and directional statutory stretches by splitting road polylines.

    Returns (replaced_feature_ids, split_features, resolved_records) where each item in
    split_features is a dict: {"roadCode", "name", "id", "points", "limit", "forwardOnly"}.
    """
    by_name = defaultdict(list)
    by_id = defaultdict(list)
    for road in roads:
        by_id[road["id"]].append(road)
        if road["name"]:
            by_name[road["name"]].append(road)

    def feats_for(road_name):
        out = []
        seen_objs = set()
        for alias in CORRIDOR_ALIASES.get(road_name, [road_name]):
            for r in by_name.get(alias, []):
                if id(r) not in seen_objs:
                    seen_objs.add(id(r))
                    out.append(r)
        for fid in CORRIDOR_BRIDGE_FIDS.get(road_name, ()):
            for r in by_id.get(fid, ()):
                if id(r) not in seen_objs:
                    seen_objs.add(id(r))
                    out.append(r)
        return out

    # Spatial index for lamp posts
    lp_grid = defaultdict(list)
    cell = 0.005
    for num, pt in (lamp_posts or []):
        lp_grid[(math.floor(pt[0] / cell), math.floor(pt[1] / cell))].append((num, pt))

    lp_cache = {}

    def lps_near_road(road_name, max_dist_m=100.0):
        if road_name in lp_cache:
            return lp_cache[road_name]
        feats = feats_for(road_name)
        cells = set()
        for feat in feats:
            for lon, lat in feat["points"]:
                cx, cy = math.floor(lon / cell), math.floor(lat / cell)
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        cells.add((cx + dx, cy + dy))
        out, seen = [], set()
        for c_key in cells:
            for num, pt in lp_grid.get(c_key, []):
                key = (num, pt)
                if key in seen:
                    continue
                seen.add(key)
                best_d, best_proj, best_fid = float("inf"), None, None
                for feat in feats:
                    xs = [p[0] for p in feat["points"]]
                    ys = [p[1] for p in feat["points"]]
                    if (pt[0] < min(xs) - 0.0015 or pt[0] > max(xs) + 0.0015
                            or pt[1] < min(ys) - 0.0015 or pt[1] > max(ys) + 0.0015):
                        continue
                    d, _, _, proj = point_polyline_project(pt, feat["points"])
                    if d < best_d:
                        best_d, best_proj, best_fid = d, proj, feat["id"]
                if best_d <= max_dist_m:
                    out.append((num, pt, best_d, best_proj, best_fid))
        lp_cache[road_name] = out
        return out

    def resolve_lp(lp_raw, road_name):
        near = lps_near_road(road_name, 100.0)
        if not near:
            return None
        base = norm_lp(lp_raw)
        variants = [base]
        if not base.endswith("F"):
            variants.append(base + "F")
        if base.endswith("F"):
            variants.append(base[:-1])
        if base.startswith("LP"):
            variants.append(base[2:])
        else:
            variants.append("LP" + base)
        if base.startswith("P") and len(base) >= 2 and base[1].isdigit():
            variants.extend([base[1:], base + "F", "LP" + base[1:]])
        by_num = defaultdict(list)
        for item in near:
            by_num[item[0]].append(item)
        for v in variants:
            if v in by_num:
                best = min(by_num[v], key=lambda x: x[2])
                return {"pt": best[3], "dist": best[2], "method": f"lp-exact({v})"}
        # Sequential neighbor fallback on same road within ±10 numbers (e.g. 597/598 -> 593-5,
        # 1171S25 -> 1171S23, 2F2 -> 2F3, 667 -> 664). Never swallow digits into prefix!
        m = re.fullmatch(r"([A-Z]*?(?:\d+[A-Z]+)?)(\d+)(?:[A-Z])?", base)
        if m:
            pref, target_n = m.group(1), int(m.group(2))
            cands = []
            for num, pt, d, proj, fid in near:
                m2 = re.fullmatch(r"([A-Z]*?(?:\d+[A-Z]+)?)(\d+)(?:[A-Z]|-\d+|/\d+[A-Z]?)?", num)
                if not m2:
                    continue
                if m2.group(1) == pref and abs(int(m2.group(2)) - target_n) <= 10:
                    cands.append((abs(int(m2.group(2)) - target_n), d, num, proj))
            if cands:
                cands.sort()
                delta, d, num, proj = cands[0]
                return {"pt": proj, "dist": d, "method": f"lp-neighbor(±{delta}:{num})"}
        return None

    def resolve_junction(road_a, road_b, max_dist_m=50.0):
        fa, fb = feats_for(road_a), feats_for(road_b)
        if not fa or not fb:
            return None
        va = {tuple(p) for f in fa for p in f["points"]}
        vb = {tuple(p) for f in fb for p in f["points"]}
        shared = va & vb
        if shared:
            clusters = []
            for p in sorted(shared):
                placed = False
                for cl in clusters:
                    if any(dist_m(p, q) <= 65.0 for q in cl):
                        cl.append(p)
                        placed = True
                        break
                if not placed:
                    clusters.append([p])
            if len(clusters) == 1:
                cl = clusters[0]
                cx = sum(p[0] for p in cl) / len(cl)
                cy = sum(p[1] for p in cl) / len(cl)
                best = min((point_polyline_project((cx, cy), f["points"]) for f in fa), key=lambda x: x[0])
                return {"pt": best[3], "dist": best[0], "method": f"junction-exact({len(cl)})"}
        best = (float("inf"), None)
        for f1 in fa:
            for p1 in f1["points"]:
                for f2 in fb:
                    xs = [p[0] for p in f2["points"]]
                    ys = [p[1] for p in f2["points"]]
                    if (p1[0] < min(xs) - 0.001 or p1[0] > max(xs) + 0.001
                            or p1[1] < min(ys) - 0.001 or p1[1] > max(ys) + 0.001):
                        continue
                    d, _, _, _ = point_polyline_project(p1, f2["points"])
                    if d < best[0]:
                        best = (d, tuple(p1))
        if best[0] <= max_dist_m:
            return {"pt": best[1], "dist": best[0], "method": f"junction-prox({best[0]:.1f}m)"}
        return None

    def resolve_road_end(road_name, side):
        pts = [tuple(p) for f in feats_for(road_name) for p in f["points"]]
        if not pts:
            return None
        if side == "east":
            pt = max(pts, key=lambda p: p[0])
        elif side == "west":
            pt = min(pts, key=lambda p: p[0])
        elif side == "north":
            pt = max(pts, key=lambda p: p[1])
        else:
            pt = min(pts, key=lambda p: p[1])
        return {"pt": pt, "dist": 0.0, "method": f"road-end({side})"}

    known_roads = set(by_name.keys())
    road_clauses = defaultdict(list)
    for rule in rules:
        if rule["scope"] != "partial" or not rule["road"]:
            continue
        road = rule["road"]
        desc_norm = normalize(rule["description"])
        if "EXCLUDING" in desc_norm or "SLIP ROAD" in desc_norm or "INTERCHANGE FROM EXIT" in desc_norm:
            continue
        for cl in _split_clauses(rule):
            dir_hint = None
            m_dir = re.search(r",?\s*IN THE DIRECTION TOWARDS\s+([^,;]+)", cl)
            if m_dir:
                dir_hint = m_dir.group(1).strip(" .;")
                cl_clean = (cl[:m_dir.start()] + " " + cl[m_dir.end():]).strip(" ,;.")
            else:
                cl_clean = cl
            m = re.search(r"BETWEEN\s+(.+?)\s+AND\s+(.+?)$", cl_clean) or re.search(r"FROM\s+(.+?)\s+TO\s+(.+?)$", cl_clean)
            if not m:
                continue
            ep1 = _parse_endpoint(m.group(1), known_roads)
            ep2 = _parse_endpoint(m.group(2), known_roads)

            def _res(ep):
                if ep[0] == "lamp_post":
                    override = ROAD_LP_ALIASES.get((road, norm_lp(ep[1])))
                    if override and override[0] == "road_end":
                        return resolve_road_end(road, override[1])
                    return resolve_lp(ep[1], road)
                if ep[0] == "road":
                    return resolve_junction(road, ep[1])
                if ep[0] == "road_end":
                    return resolve_road_end(road, ep[1])
                return None

            r1, r2 = _res(ep1), _res(ep2)
            if r1 and r2:
                road_clauses[road].append({
                    "rule": rule,
                    "limit": rule["limit"],
                    "p1": r1["pt"],
                    "p2": r2["pt"],
                    "m1": r1["method"],
                    "m2": r2["method"],
                    "ep1": ep1,
                    "ep2": ep2,
                    "dir_hint": dir_hint,
                })

    replaced_fids = set()
    split_features = []
    resolved_records = []

    for road_name, clauses in sorted(road_clauses.items()):
        feats = feats_for(road_name)
        if not feats:
            continue
        split_pts = [c["p1"] for c in clauses] + [c["p2"] for c in clauses]
        sub_feats, adj, uniq_nodes = _split_and_graph(feats, split_pts)
        sf_dir_limits = defaultdict(lambda: {1: set(), -1: set()})
        road_resolved = []

        for c in clauses:
            path = _shortest_corridor(adj, uniq_nodes, c["p1"], c["p2"])
            if not path:
                continue
            if c["dir_hint"]:
                tgt = DIRECTION_TARGETS.get(c["dir_hint"])
                if tgt is None and c["dir_hint"] in by_name:
                    tpts = [p for f in by_name[c["dir_hint"]] for p in f["points"]]
                    tgt = (sum(p[0] for p in tpts) / len(tpts), sum(p[1] for p in tpts) / len(tpts))
                reverse_dir = bool(tgt is not None and dist_m(c["p1"], tgt) < dist_m(c["p2"], tgt))
                for sf_idx, orient in path:
                    sf_dir_limits[sf_idx][-orient if reverse_dir else orient].add(c["limit"])
            else:
                for sf_idx, orient in path:
                    sf_dir_limits[sf_idx][1].add(c["limit"])
                    sf_dir_limits[sf_idx][-1].add(c["limit"])
            road_resolved.append({
                "legalEntry": c["rule"]["id"],
                "road": road_name,
                "limit": c["limit"],
                "direction": c["dir_hint"],
                "boundaries": [
                    {"spec": list(c["ep1"]), "point": list(c["p1"]), "method": c["m1"]},
                    {"spec": list(c["ep2"]), "point": list(c["p2"]), "method": c["m2"]},
                ],
                "subSegments": len(path),
                "source": c["rule"]["source"],
            })

        if not road_resolved:
            continue
        resolved_records.extend(road_resolved)
        for feat in feats:
            replaced_fids.add(feat["id"])
        for sf_idx, sf in enumerate(sub_feats):
            parent = sf["parent"]
            pts = [list(p) for p in sf["points"]]
            l_fwd = sf_dir_limits[sf_idx][1]
            l_rev = sf_dir_limits[sf_idx][-1]
            lim_fwd = next(iter(l_fwd)) if len(l_fwd) == 1 else None
            lim_rev = next(iter(l_rev)) if len(l_rev) == 1 else None
            if lim_fwd == lim_rev:
                split_features.append({
                    "id": parent["id"],
                    "roadCode": parent["roadCode"],
                    "name": parent["name"],
                    "points": pts,
                    "limit": lim_fwd,
                    "forwardOnly": False,
                })
            else:
                split_features.append({
                    "id": parent["id"],
                    "roadCode": parent["roadCode"],
                    "name": parent["name"],
                    "points": pts,
                    "limit": lim_fwd,
                    "forwardOnly": True,
                })
                split_features.append({
                    "id": parent["id"],
                    "roadCode": parent["roadCode"],
                    "name": parent["name"],
                    "points": list(reversed(pts)),
                    "limit": lim_rev,
                    "forwardOnly": True,
                })

    return replaced_fids, split_features, resolved_records


def resolve_junction_ranges(roads, rules):
    """Legacy strict tree-only named-junction resolver retained for unit-test coverage."""
    by_name = defaultdict(list)
    vertices = defaultdict(set)
    for road in roads:
        if road["name"]:
            by_name[road["name"]].append(road)
            vertices[road["name"]].update(map(tuple, road["points"]))
    proposals = defaultdict(set)
    resolved = []
    for rule in rules:
        if rule["scope"] != "partial" or not rule["road"]:
            continue
        text = normalize(rule["description"])
        match = re.search(r" BETWEEN (.+?) AND (.+?)\.$", text)
        if not match or any(word in text for word in ["DIRECTION", "LAMP POST", "SLIP ROAD", "TUNNEL"]):
            continue
        a_name, b_name = match.groups()
        primary = rule["road"]
        a = vertices[primary] & vertices[a_name]
        b = vertices[primary] & vertices[b_name]
        if len(a) != 1 or len(b) != 1:
            continue
        start, end = next(iter(a)), next(iter(b))
        graph = defaultdict(set)
        for road in by_name[primary]:
            for x, y in zip(map(tuple, road["points"]), map(tuple, road["points"][1:])):
                if x != y:
                    graph[x].add(y)
                    graph[y].add(x)
        visited = {start: None}
        pending = deque([start])
        while pending:
            node = pending.popleft()
            for nxt in graph[node]:
                if nxt not in visited:
                    visited[nxt] = node
                    pending.append(nxt)
        if end not in visited or sum(len(graph[node]) for node in visited) != 2 * (len(visited) - 1):
            continue
        path_edges = set()
        node = end
        while visited[node] is not None:
            prev = visited[node]
            path_edges.add(frozenset((node, prev)))
            node = prev
        ids = []
        for road in by_name[primary]:
            points = list(map(tuple, road["points"]))
            edges = {frozenset((x, y)) for x, y in zip(points, points[1:]) if x != y}
            if edges and edges <= path_edges:
                proposals[road["id"]].add(rule["limit"])
                ids.append(road["id"])
        if ids:
            resolved.append({
                "legalEntry": rule["id"],
                "road": primary,
                "limit": rule["limit"],
                "boundaryNames": [a_name, b_name],
                "boundaryJunctions": [list(start), list(end)],
                "featureIds": ids,
                "source": rule["source"],
            })
    return {identity: next(iter(values)) for identity, values in proposals.items() if len(values) == 1}, resolved


def publish(roads, rules, names, whole_only, lamp_posts, report, effective_date):
    curated = json.loads((ROOT / "sites/speedlimit/data/verified-road-sections.json").read_text(encoding="utf-8"))
    if "RoadSectionLine_Sep2026.zip" in report["sourcesSha256"]:
        if curated["roadGeometrySha256"] != report["sourcesSha256"]["RoadSectionLine_Sep2026.zip"]:
            raise ValueError("Road geometry changed; review curated feature IDs before publishing")
    by_id = {road["id"]: road for road in roads}
    for correction in curated.get("nameCorrections", []):
        road = by_id[correction["featureId"]]
        if road["roadCode"] not in (correction["sourceRoadCode"], correction["roadCode"]):
            raise AssertionError(f"Unexpected code on {correction['featureId']}: {road['roadCode']}")
        road.update(roadCode=correction["roadCode"], name=correction["name"])

    whole_limits = {rule["road"]: rule["limit"] for rule in rules if rule["road"] in whole_only}
    replaced_fids, split_features, resolved = resolve_statutory_segments(roads, rules, lamp_posts)

    curated_overrides = {}
    for section in curated.get("sections", []):
        source = next(rule for rule in rules if rule["id"] == section["legalEntry"])
        assert source["road"] == section["name"] and source["limit"] == section["limit"]
        for identity in section["featureIds"]:
            assert by_id[identity]["roadCode"] == section["roadCode"]
            curated_overrides[identity] = section["limit"]

    identities = sorted({road["roadCode"] for road in roads})
    index = {code: i for i, code in enumerate(identities)}
    labels = [[code, names.get(code)] for code in identities]

    features = []
    for sf in split_features:
        row = [index[sf["roadCode"]], curated_overrides.get(sf["id"], sf["limit"]), sf["id"], sf["points"]]
        if sf["forwardOnly"]:
            row.append(1)
        features.append(row)
    for road in roads:
        if road["id"] in replaced_fids:
            continue
        lim = curated_overrides.get(road["id"], whole_limits.get(road["name"]))
        features.append([index[road["roadCode"]], lim, road["id"], road["points"]])

    directional_parts = sum(1 for row in features if len(row) == 5)
    metadata = {
        **report,
        "roadParts": len(features),
        "verifiedRoadParts": sum(row[1] is not None for row in features),
        "directionalRoadParts": directional_parts,
        "mappedRoadNames": len({labels[row[0]][1] for row in features if row[1] is not None and labels[row[0]][1]}),
        "resolvedPartialClauses": len(resolved),
        "resolvedLampPostClauses": sum(
            1 for r in resolved if any(b["spec"][0] == "lamp_post" for b in r["boundaries"])
        ),
        "geometryDate": "2026-09",
        "legalEffectiveDate": effective_date,
        "status": "Includes whole-road, junction-range, lamp-post and directional statutory limits; unresolved stretches use sign/default fallback.",
        "geometrySource": "https://datamall.lta.gov.sg/content/dam/datamall/datasets/Geospatial/RoadSectionLine_Sep2026.zip",
        "lampPostSource": "https://data.gov.sg/datasets/d_ca109de3e83efdd9a10bc5f3dda70a98/view",
        "legalSource": "https://sso.agc.gov.sg/SL/RTA1961-N6",
    }
    compact = lambda value: json.dumps(value, separators=(",", ":"))
    target = ROOT / "sites/speedlimit/static/network.mjs"
    target.write_text(
        "// Generated by scripts/speedlimit_roads.py --publish. See DATA.md.\n"
        + "export const NETWORK_INFO = Object.freeze(" + compact(metadata) + ");\n"
        + "// Road identities: [official code, name]. Features: [road index, verified km/h or null, source feature ID, lon/lat vertices, optional 1 for forward-only].\n"
        + "export const ROAD_IDENTITIES = " + compact(labels) + ";\n"
        + "export const ROAD_FEATURES = " + compact(features) + ";\n",
        encoding="utf-8",
    )
    (ROOT / "sites/speedlimit/data/road-coverage.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    (ROOT / "sites/speedlimit/data/resolved-road-sections.json").write_text(json.dumps(resolved, indent=2), encoding="utf-8")
    print(
        f"Published {len(features)} road parts ({directional_parts} directional); "
        f"{metadata['verifiedRoadParts']} mapped across {metadata['mappedRoadNames']} roads "
        f"({metadata['resolvedPartialClauses']} partial clauses, {metadata['resolvedLampPostClauses']} lamp-post clauses)."
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    roads, names, geom_files = load_base_geometry()
    rules, legal_files, effective_date = legal_rules(names)
    lamp_posts = load_lamp_posts()
    by_name = defaultdict(list)
    for rule in rules:
        if rule["road"]:
            by_name[rule["road"]].append(rule)
    known_names = {road["name"] for road in roads if road["name"]}
    whole_only = {
        name for name, entries in by_name.items()
        if all(rule["scope"] == "whole" for rule in entries)
        and len({rule["limit"] for rule in entries}) == 1
    }
    files = geom_files + legal_files + ([TMP / "lamp-posts.geojson"] if (TMP / "lamp-posts.geojson").exists() else [])
    report = {
        "baseRoadParts": len(roads),
        "vertices": sum(len(road["points"]) for road in roads),
        "namedRoadParts": sum(road["name"] is not None for road in roads),
        "roadNames": len(known_names),
        "legalEntries": len(rules),
        "lampPostCount": len(lamp_posts),
        "scopeCounts": dict(Counter(rule["scope"] for rule in rules)),
        "wholeRoadRulesWithoutOtherExceptions": len(whole_only & known_names),
        "partialOrEstateRoadNames": len({name for name in by_name if name not in whole_only}),
        "sourcesSha256": {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in files},
        "status": "Inspection only.",
    }
    if args.publish:
        publish(roads, rules, names, whole_only, lamp_posts, report, effective_date)
    else:
        print(json.dumps({k: v for k, v in report.items() if k != "sourcesSha256"}, indent=2))


if __name__ == "__main__":
    main()
