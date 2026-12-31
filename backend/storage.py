"""Saves plans to Supabase through its REST API."""
import json
import os
import urllib.request
from pathlib import Path


class StorageError(Exception):
    pass


def _load_env():
    path = Path(__file__).with_name(".env")
    if path.exists():
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            name, sep, value = line.partition("=")
            if sep and not name.startswith("#"):
                os.environ.setdefault(name.strip(), value.strip().strip("\"'"))


def _call(query="", row=None):
    _load_env()
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_KEY")
    if not url or not key:
        raise StorageError("Supabase is not set up yet. See the README.")
    headers = {"apikey": key, "Authorization": f"Bearer {key}",
               "Content-Type": "application/json", "Prefer": "return=minimal"}
    data = None if row is None else json.dumps(row).encode()
    try:
        request = urllib.request.Request(
            f"{url.rstrip('/')}/rest/v1/plans{query}", data=data, headers=headers)
        with urllib.request.urlopen(request, timeout=10) as response:
            body = response.read()
        return json.loads(body) if body else None
    except (OSError, ValueError) as e:
        raise StorageError("Supabase request failed. Check the URL, key "
                           "and table.") from e


def save(row):
    _call(row=row)


def recent():
    return _call("?select=*&order=created_at.desc&limit=5")
