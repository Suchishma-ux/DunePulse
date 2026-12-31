import pytest

from app import app, engine


@pytest.mark.parametrize("drought", [0, 0.3, 0.8])
@pytest.mark.parametrize("worm", [0, 1])
def test_plan_respects_limits(drought, worm):
    p = engine.plan(drought=drought, worm=worm)
    assert sum(p["water"].values()) <= p["available"] + 0.5
    assert p["water"]["settlements"] >= min(380, p["available"]) - 0.5
    chosen = [z for z in p["zones"] if z["selected"]]
    assert len(chosen) <= 4
    assert all(z["danger"] <= 0.6 for z in chosen)


def test_models_beat_simple_baselines():
    m = engine.metrics
    assert m["risk_accuracy"] > m["risk_baseline"]
    assert m["water_mae"] < m["water_baseline_mae"]


def test_api():
    client = app.test_client()
    assert client.get("/api/plan").status_code == 200
    assert client.get("/api/plan?drought=nan").status_code == 400
    assert client.get("/api/plan?price=abc").status_code == 400


def test_drought_never_increases_extraction_water():
    used = [engine.plan(drought=d)["water"]["extraction"]
            for d in (0, 0.2, 0.4, 0.6, 0.8)]
    assert used == sorted(used, reverse=True)


def test_anomalies_appear_with_sandworm_activity():
    assert engine.find_anomalies(1).sum() > engine.find_anomalies(0).sum()


def test_longer_reserve_leaves_less_water_today():
    assert (engine.plan(reserve_days=90)["available"]
            < engine.plan(reserve_days=14)["available"])


def test_save_and_list_plans(monkeypatch):
    rows = []
    monkeypatch.setattr("storage.save", rows.append)
    monkeypatch.setattr("storage.recent", lambda: rows)
    client = app.test_client()
    assert client.post("/api/plans", json={"drought": 0.2}).status_code == 201
    assert client.get("/api/plans").get_json()[0]["zones"]
    assert client.post("/api/plans", json={"drought": 9}).status_code == 400
