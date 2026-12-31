"""Flask API. Run: python app.py"""
import math

from flask import Flask, jsonify, request

import storage
from engine import Engine

LIMITS = {  # name: (min, max, default)
    "drought": (0, 0.8, 0), "worm": (0, 1, 0), "price": (10, 150, 60),
    "max_crews": (0, 12, 4), "reserve": (0, 4000, 2000),
    "reserve_days": (14, 180, 14),
}

# also serves the built dashboard when deployed
app = Flask(__name__, static_folder="../frontend/dist", static_url_path="/")
engine = Engine()


def read_settings(source):
    """Validate settings. Returns (settings, error message)."""
    args = {}
    for name, (lo, hi, default) in LIMITS.items():
        try:
            value = float(source.get(name, default))
        except (TypeError, ValueError):
            return None, f"{name} must be a number"
        if not math.isfinite(value) or not lo <= value <= hi:
            return None, f"{name} must be between {lo} and {hi}"
        args[name] = value
    args["max_crews"] = int(args["max_crews"])
    args["reserve_days"] = int(args["reserve_days"])
    return args, None


@app.get("/")
def home():
    return app.send_static_file("index.html")


@app.get("/api/plan")
def plan():
    args, error = read_settings(request.args)
    if error:
        return jsonify(error=error), 400
    return jsonify(engine.plan(**args))


@app.post("/api/plans")
def save_plan():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(error="send settings as JSON"), 400
    args, error = read_settings(body)
    if error:
        return jsonify(error=error), 400
    result = engine.plan(**args)  # recompute, never trust client results
    row = {
        "settings": args,
        "zones": [z["zone"] for z in result["zones"] if z["selected"]],
        "water": result["water"],
        "profit": result["profit"],
    }
    try:
        storage.save(row)
    except storage.StorageError as e:
        return jsonify(error=str(e)), 503
    return jsonify(ok=True), 201


@app.get("/api/plans")
def saved_plans():
    try:
        return jsonify(storage.recent())
    except storage.StorageError as e:
        return jsonify(error=str(e)), 503


if __name__ == "__main__":
    app.run(port=5000)
