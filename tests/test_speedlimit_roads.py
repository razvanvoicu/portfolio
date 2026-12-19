"""Boundary-resolution regressions for statutory speed-limit compilation."""
from scripts.speedlimit_roads import resolve_junction_ranges, resolve_statutory_segments


def road(identity, name, points, code=None):
    return {"id": identity, "roadCode": code or f"R{identity:02d}00A", "name": name, "points": points}


def rule(scope="partial", description=None, limit=60, road_name="MAIN ROAD"):
    return {
        "id": "test",
        "road": road_name,
        "limit": limit,
        "scope": scope,
        "description": description or "Main Road — that part of Main Road between A Road and B Road.",
        "source": "test",
    }


def test_only_geometry_between_named_junctions_receives_limit():
    roads = [
        road(1, "MAIN ROAD", [[0, 0], [1, 0]]),
        road(2, "MAIN ROAD", [[1, 0], [2, 0]]),
        road(3, "MAIN ROAD", [[2, 0], [3, 0]]),
        road(4, "A ROAD", [[1, 0], [1, 1]]),
        road(5, "B ROAD", [[2, 0], [2, 1]]),
    ]
    limits, records = resolve_junction_ranges(roads, [rule()])
    assert limits == {2: 60}
    assert records[0]["featureIds"] == [2]
    assert resolve_junction_ranges(roads, [rule("estate")])[0] == {}


def test_ambiguous_paths_and_missing_exact_junctions_stay_unresolved():
    roads = [
        road(1, "MAIN ROAD", [[0, 0], [1, 0], [2, 0]]),
        road(2, "MAIN ROAD", [[0, 0], [1, 1], [2, 0]]),
        road(3, "A ROAD", [[0, 0], [0, -1]]),
        road(4, "B ROAD", [[2, 0], [2, -1]]),
    ]
    assert resolve_junction_ranges(roads, [rule()])[0] == {}
    roads[0]["points"] = [[0.001, 0], [1, 0], [2, 0]]
    roads.pop(1)
    assert resolve_junction_ranges(roads, [rule()])[0] == {}


def test_feature_straddling_legal_boundary_is_not_assigned_whole_limit():
    roads = [
        road(1, "MAIN ROAD", [[0, 0], [1, 0], [2, 0], [3, 0]]),
        road(2, "A ROAD", [[1, 0], [1, 1]]),
        road(3, "B ROAD", [[2, 0], [2, 1]]),
    ]
    assert resolve_junction_ranges(roads, [rule()])[0] == {}


def test_lamp_post_resolution_splits_straddling_feature_and_assigns_directional_limits():
    # Single continuous north-south expressway polyline straddling LP 10 and LP 20
    roads = [
        road(1, "TEST EXPRESSWAY", [[103.8000, 1.3000], [103.8000, 1.3200]], code="TEX01A"),
    ]
    lamp_posts = [
        ("10", (103.8001, 1.3050)),
        ("20", (103.8001, 1.3150)),
    ]
    rules = [
        rule(
            road_name="TEST EXPRESSWAY",
            limit=70,
            description=(
                "Test Expressway — that part of Test Expressway between lamp post No. 10 "
                "and lamp post No. 20, in the direction towards Woodlands Checkpoint."
            ),
        ),
        rule(
            road_name="TEST EXPRESSWAY",
            limit=90,
            description=(
                "Test Expressway — that part of Test Expressway between lamp post No. 20 "
                "and lamp post No. 10, in the direction towards City."
            ),
        ),
    ]
    replaced, split_features, resolved = resolve_statutory_segments(roads, rules, lamp_posts)
    assert replaced == {1}
    assert len(resolved) == 2
    # The middle segment (1.305 -> 1.315) must split into two directional features: 70 NB, 90 SB
    dir_mid = [f for f in split_features if f["forwardOnly"]]
    assert len(dir_mid) == 2
    nb = next(f for f in dir_mid if f["points"][-1][1] > f["points"][0][1])
    sb = next(f for f in dir_mid if f["points"][-1][1] < f["points"][0][1])
    assert nb["limit"] == 70
    assert sb["limit"] == 90
    # Segments outside LP 10..20 remain unmapped (None)
    unmapped = [f for f in split_features if not f["forwardOnly"]]
    assert len(unmapped) == 2
    assert all(f["limit"] is None for f in unmapped)
