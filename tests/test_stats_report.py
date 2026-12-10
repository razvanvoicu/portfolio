from datetime import datetime, timezone
from pathlib import Path

from scripts.stats_report import (
    aggregate_stats,
    classify_non_public_ip,
    parse_args,
    render_html,
    render_markdown,
    resolve_countries,
)


def test_classify_non_public_ip():
    assert classify_non_public_ip("unknown") == "Unknown"
    assert classify_non_public_ip("") == "Unknown"
    assert classify_non_public_ip("not-an-ip") == "Unknown"
    assert classify_non_public_ip("127.0.0.1") == "Local / Private"
    assert classify_non_public_ip("10.0.0.5") == "Local / Private"
    assert classify_non_public_ip("::1") == "Local / Private"
    assert classify_non_public_ip("8.8.8.8") is None
    assert classify_non_public_ip("2a03:2880:f812:19::") is None


def test_resolve_countries_uses_cache_and_batches(tmp_path: Path):
    cache_file = tmp_path / "ip-cache.json"
    calls: list[list[str]] = []

    def fake_lookup(batch: list[str]) -> dict[str, str]:
        calls.append(batch)
        return {ip: ("Singapore" if ip.startswith("1.") else "United States") for ip in batch}

    ips = {"1.2.3.4", "8.8.8.8", "127.0.0.1", "unknown"}
    first = resolve_countries(ips, cache_path=cache_file, use_cache=True, batch_lookup=fake_lookup)
    assert first == {
        "1.2.3.4": "Singapore",
        "8.8.8.8": "United States",
        "127.0.0.1": "Local / Private",
        "unknown": "Unknown",
    }
    assert calls == [["1.2.3.4", "8.8.8.8"]]

    # Second run should hit cache without any network calls
    second = resolve_countries(ips, cache_path=cache_file, use_cache=True, batch_lookup=fake_lookup)
    assert second == first
    assert len(calls) == 1


def test_aggregate_and_render_markdown_sorting_and_dedup():
    events = [
        # Browser b1 visits notes twice from SG and portfolio once from SG (same browser across 2 apps!)
        {"app": "notes.raz.sg", "browser": "b1", "ip": "1.1.1.1"},
        {"app": "notes.raz.sg", "browser": "b1", "ip": "1.1.1.1"},
        {"app": "portfolio.raz.sg", "browser": "b1", "ip": "1.1.1.1"},
        # Browser b2 visits notes once from US
        {"app": "notes.raz.sg", "browser": "b2", "ip": "2.2.2.2"},
        # Browser b3 visits parkingskill twice from US
        {"app": "parkingskill.raz.sg", "browser": "b3", "ip": "2.2.2.2"},
        {"app": "parkingskill.raz.sg", "browser": "b3", "ip": "2.2.2.2"},
    ]
    ip_countries = {"1.1.1.1": "Singapore", "2.2.2.2": "United States"}
    stats = aggregate_stats(events, ip_countries)

    assert stats["total_visits"] == 6
    assert stats["total_browsers"] == 3  # b1, b2, b3 (b1 deduplicated across apps)

    assert stats["by_app"] == [
        {"app": "notes.raz.sg", "visits": 3, "browsers": 2},
        {"app": "parkingskill.raz.sg", "visits": 2, "browsers": 1},
        {"app": "portfolio.raz.sg", "visits": 1, "browsers": 1},
    ]

    # SG and US both have 3 visits; US has 2 browsers vs SG 1 browser -> US first on tie-breaker
    assert stats["by_country"] == [
        {"country": "United States", "visits": 3, "browsers": 2},
        {"country": "Singapore", "visits": 3, "browsers": 1},
    ]

    assert [a["app"] for a in stats["by_app_country"]] == [
        "notes.raz.sg",
        "parkingskill.raz.sg",
        "portfolio.raz.sg",
    ]
    assert stats["by_app_country"][0]["countries"] == [
        {"country": "Singapore", "visits": 2, "browsers": 1},
        {"country": "United States", "visits": 1, "browsers": 1},
    ]

    md = render_markdown(stats, generated_at=datetime(2026, 12, 10, 6, 30, 0, tzinfo=timezone.utc))
    assert "# Site Access Statistics Report" in md
    assert "| Total visits | 6 |" in md
    assert "| Total individual browsers | 3 |" in md
    assert "### `notes.raz.sg`" in md
    assert "| Singapore | 2 | 1 |" in md

    html_out = render_html(stats, generated_at=datetime(2026, 12, 10, 6, 30, 0, tzinfo=timezone.utc))
    assert "<h1>Site Access Statistics Report</h1>" in html_out
    assert "<td>Total visits</td><td class=\"num\">6</td>" in html_out
    assert "<td>Total individual browsers</td><td class=\"num\">3</td>" in html_out
    assert "<code>notes.raz.sg</code>" in html_out
    assert parse_args(["--pdf"]).pdf is True
    assert parse_args([]).pdf is False
