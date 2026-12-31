"""Data simulation, ML models and optimiser for the Arrakis system.

All data is synthetic. Each zone has hidden factors the models never see,
so they cannot simply relearn the generating formulas.
"""
import numpy as np
import pandas as pd
import pulp
from sklearn.ensemble import (IsolationForest, RandomForestClassifier,
                              RandomForestRegressor)
from sklearn.linear_model import Ridge
from sklearn.metrics import accuracy_score, mean_absolute_error

N_ZONES, N_DAYS = 12, 720
RISK_FEATURES = ["wind", "vibration", "temperature", "distance"]
ENV_FEATURES = ["wind", "vibration", "temperature"]
SPICE_FEATURES = ["sand_reading", "temperature", "wind", "distance"]


def simulate(seed=7):
    rng = np.random.default_rng(seed)
    zones = pd.DataFrame({
        "zone": [f"Zone {i + 1}" for i in range(N_ZONES)],
        "x": rng.uniform(5, 95, N_ZONES).round(1),
        "y": rng.uniform(5, 95, N_ZONES).round(1),
        "richness": rng.uniform(30, 100, N_ZONES),
        "worm_bias": rng.normal(0, 0.6, N_ZONES),  # hidden
    })
    zones["distance"] = np.hypot(zones.x - 50, zones.y - 50).round(1)

    rows = []
    for day in range(N_DAYS):
        season = np.sin(2 * np.pi * day / 360)
        for i, z in zones.iterrows():
            wind = max(0, rng.normal(35 + 15 * season, 12))
            vibration = max(0, rng.normal(4 + z.worm_bias, 1.5))
            temperature = rng.normal(42 + 6 * season, 3)
            hazard = (0.05 * wind + 0.7 * vibration + 0.01 * z.distance
                      + z.worm_bias + rng.normal(0, 0.8))
            rows.append({
                "day": day, "zone_id": i, "wind": wind,
                "vibration": vibration, "temperature": temperature,
                "distance": z.distance,
                "sand_reading": z.richness + rng.normal(0, 10),
                "spice_yield": max(0, z.richness - 0.15 * wind + rng.normal(0, 6)),
                "hazard": hazard,
            })
    history = pd.DataFrame(rows)
    # 0 = low, 1 = medium, 2 = high
    history["risk"] = pd.qcut(history.hazard, [0, .5, .8, 1], labels=False)

    days = np.arange(N_DAYS)
    inflow = (520 + 90 * np.sin(2 * np.pi * days / 360 + 1.0)
              + 25 * np.sin(2 * np.pi * days / 30) + rng.normal(0, 18, N_DAYS))
    return zones, history, inflow


def _lags(series, t):
    """Features to predict day t using only days before t."""
    return [series[t - 1], series[t - 7], series[t - 30],
            np.mean(series[t - 7:t]),
            np.sin(2 * np.pi * t / 360), np.cos(2 * np.pi * t / 360)]


class Engine:
    def __init__(self, seed=7):
        self.zones, self.history, self.inflow = simulate(seed)
        self.metrics = {}
        self._train_zone_models()
        self._train_water_model()
        train = self.history[self.history.day < 600]
        self.anomaly_model = IsolationForest(
            contamination=0.02, random_state=0).fit(train[ENV_FEATURES])

    def _train_zone_models(self):
        h = self.history
        train, test = h[h.day < 600], h[h.day >= 600]  # split by time

        self.risk_model = RandomForestClassifier(
            n_estimators=80, min_samples_leaf=15, random_state=0)
        self.risk_model.fit(train[RISK_FEATURES], train.risk)
        self.metrics["risk_accuracy"] = accuracy_score(
            test.risk, self.risk_model.predict(test[RISK_FEATURES]))
        self.metrics["risk_baseline"] = (test.risk == 0).mean()

        self.spice_model = RandomForestRegressor(
            n_estimators=60, min_samples_leaf=20, random_state=0)
        self.spice_model.fit(train[SPICE_FEATURES], train.spice_yield)
        self.metrics["spice_mae"] = mean_absolute_error(
            test.spice_yield, self.spice_model.predict(test[SPICE_FEATURES]))

    def _train_water_model(self):
        s = self.inflow
        X = np.array([_lags(s, t) for t in range(30, len(s))])
        y = s[30:]
        cut = 600 - 30
        self.water_model = Ridge(alpha=1.0).fit(X[:cut], y[:cut])
        self.metrics["water_mae"] = mean_absolute_error(
            y[cut:], self.water_model.predict(X[cut:]))
        # naive baseline: tomorrow equals today
        self.metrics["water_baseline_mae"] = mean_absolute_error(
            y[cut:], s[cut + 29:-1])

    def forecast_inflow(self, horizon=14, drought=0.0):
        series = list(self.inflow)
        for _ in range(horizon):
            t = len(series)
            series.append(float(self.water_model.predict([_lags(series, t)])[0]))
        return [v * (1 - drought) for v in series[-horizon:]]

    def assess_zones(self, worm=0.0):
        """Today's conditions = average of the last 7 days per zone."""
        recent = self.history[self.history.day >= N_DAYS - 7]
        now = recent.groupby("zone_id")[RISK_FEATURES + ["sand_reading"]].mean()
        now["vibration"] += 4 * worm
        proba = self.risk_model.predict_proba(now[RISK_FEATURES])
        out = self.zones[["zone", "x", "y", "distance"]].copy()
        out["spice"] = self.spice_model.predict(now[SPICE_FEATURES])
        out["danger"] = proba[:, 1] * 0.4 + proba[:, 2]
        out["risk"] = np.array(["Low", "Medium", "High"])[proba.argmax(axis=1)]
        out["water_need"] = 25 + 0.5 * out.spice + 0.2 * out.distance
        out["cost"] = 800 + 14 * out.distance
        return out

    def find_anomalies(self, worm=0.0):
        """True for zones whose latest readings look unusual."""
        latest = self.history[self.history.day == N_DAYS - 1].sort_values("zone_id")
        readings = latest[ENV_FEATURES].copy()
        readings["vibration"] += 4 * worm
        return self.anomaly_model.predict(readings) == -1

    def plan(self, drought=0.0, worm=0.0, price=60.0, max_crews=4,
             reserve=2000.0, reserve_days=14, max_danger=0.6):
        """Choose zones and split water for one day.

        Order of priority: settlements, then a farm minimum, and only then
        extraction and extra farm water. The reserve above the safety floor
        is spread over reserve_days: more days means a more cautious plan.
        """
        settlement_demand, farm_demand, farm_min = 380.0, 150.0, 75.0
        floor = 300.0
        zones = self.assess_zones(worm)
        forecast = self.forecast_inflow(14, drought)
        available = float(np.mean(forecast)) + max(0.0, reserve - floor) / reserve_days

        settlements = min(settlement_demand, available)
        farms_base = min(farm_min, available - settlements)
        spare = available - settlements - farms_base
        zones["anomaly"] = self.find_anomalies(worm)
        zones["profit"] = price * zones.spice - zones.cost - 1500 * zones.danger

        prob = pulp.LpProblem("arrakis", pulp.LpMaximize)
        use = pulp.LpVariable.dicts("use", zones.index, cat="Binary")
        farm_extra = pulp.LpVariable("farm_extra", 0, farm_demand - farm_min)
        prob += (pulp.lpSum(use[i] * zones.profit[i] for i in zones.index)
                 + 10 * farm_extra)
        prob += (pulp.lpSum(use[i] * zones.water_need[i] for i in zones.index)
                 + farm_extra <= spare)
        prob += pulp.lpSum(use.values()) <= max_crews
        for i in zones.index:
            if zones.danger[i] > max_danger or zones.profit[i] <= 0:
                prob += use[i] == 0
        status = prob.solve(pulp.PULP_CBC_CMD(msg=False))
        if pulp.LpStatus[status] != "Optimal":
            raise RuntimeError("optimiser failed")

        zones["selected"] = [bool(round(use[i].value() or 0)) for i in zones.index]
        extraction_water = float(zones.water_need[zones.selected].sum())
        water = {
            "settlements": settlements,
            "farms": farms_base + (farm_extra.value() or 0),
            "extraction": extraction_water,
        }

        def reason(z):
            if z.selected:
                return "Selected"
            if z.danger > max_danger:
                return "Too dangerous"
            if z.profit <= 0:
                return "Not profitable"
            return "Lower priority: water or crew limit"

        zones["reason"] = zones.apply(reason, axis=1)

        # project the reservoir if this plan is repeated each day
        level, projection, alerts = reserve, [], []
        used = sum(water.values())
        for f in forecast:
            level = max(0.0, level + f - used)
            projection.append(level)
        if settlements < settlement_demand - 0.5:
            alerts.append("CRITICAL: settlements cannot be fully supplied.")
        if water["farms"] < farm_min - 0.5:
            alerts.append("Farms are below their minimum supply.")
        if min(projection) < floor - 0.5:
            alerts.append("Reservoir falls below its safety level "
                          "within 14 days.")

        unusual = list(zones.zone[zones.anomaly])
        if unusual:
            alerts.append("Unusual readings in " + ", ".join(unusual) + ".")

        return {
            "zones": zones.round(2).to_dict("records"),
            "water": {k: round(v, 1) for k, v in water.items()},
            "forecast": [round(v, 1) for v in forecast],
            "reservoir": [round(v, 1) for v in projection],
            "available": round(available, 1),
            "profit": round(float(zones.profit[zones.selected].sum())),
            "alerts": alerts,
            "metrics": {k: round(float(v), 3) for k, v in self.metrics.items()},
        }
