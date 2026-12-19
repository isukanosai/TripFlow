"""Хранение текущего плана в SQLite или PostgreSQL."""
import hashlib
import json
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent
URL = os.getenv("TRIPFLOW_DATABASE_URL", "").strip()
FILE = os.getenv("TRIPFLOW_DB", str(ROOT / "tripflow.sqlite3"))
router = APIRouter()
LIFETIME = 30 * 86400


@contextmanager
def database():
    if URL:
        import psycopg
        conn = psycopg.connect(URL, connect_timeout=7)
    else:
        conn = sqlite3.connect(FILE, timeout=10)
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA synchronous=NORMAL")

    def query(sql, *args):
        return conn.execute(sql.replace("?", "%s") if URL else sql, args)

    try:
        with conn:
            yield query
    finally:
        conn.close()


def setup():
    with database() as q:
        if not URL:
            q("PRAGMA journal_mode=WAL").fetchone()
        for sql in (ROOT / "schema.sql").read_text(encoding="utf-8").split(";"):
            if sql.strip():
                q(sql)
        q("DELETE FROM sessions WHERE touched < ?", int(time.time()) - LIFETIME)
        q("DELETE FROM geo_cache WHERE expires <= ?", int(time.time()))
        q("""DELETE FROM places WHERE snapshot NOT IN
             (SELECT snapshot FROM favorites UNION SELECT snapshot FROM route_items)""")


def cache_get(key):
    with database() as q:
        row = q("SELECT payload FROM geo_cache WHERE cache_key=? AND expires>?",
                key, int(time.time())).fetchone()
        return json.loads(row[0]) if row else None


def cache_put(key, value, ttl):
    with database() as q:
        q("""INSERT INTO geo_cache VALUES (?,?,?) ON CONFLICT(cache_key)
             DO UPDATE SET expires=excluded.expires,payload=excluded.payload""",
          key, int(time.time()) + ttl, json.dumps(value, ensure_ascii=False))


class Place(BaseModel):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,100}$")
    name: str = Field(min_length=1, max_length=500)
    city: str = Field(min_length=1, max_length=100)
    type: Literal["hotel", "fun", "transport"]
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    price: int | None = Field(default=None, ge=0, le=100000000)
    subtitle: str = Field(default="", max_length=1000)
    emoji: str = Field(default="📍", max_length=20)
    rating: float | None = Field(default=None, ge=0, le=5)
    tag: str = Field(default="", max_length=500)
    features: str = Field(default="", max_length=8000)
    access: str = Field(default="", max_length=1000)
    source: str = Field(default="Демо", max_length=100)
    website: str = Field(default="", max_length=2000)


class State(BaseModel):
    city: str = Field(min_length=1, max_length=100)
    route: list[Place] = Field(max_length=500)
    saved: list[Place] = Field(max_length=500)


def save_place(q, place):
    # Снимок не меняется при обновлении каталога или действий другого посетителя.
    fields = place.model_dump()
    key = hashlib.sha256(json.dumps(fields, sort_keys=True).encode()).hexdigest()
    values = [fields.pop(k) for k in ("id", "name", "city", "type", "lat", "lon", "price")]
    q("""INSERT INTO places VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT(snapshot) DO NOTHING""", key, *values, json.dumps(fields, ensure_ascii=False))
    return key


def unpack(row):
    code, name, city, category, lat, lon, price, details = row
    return dict(id=code, name=name, city=city, type=category, lat=lat, lon=lon,
                price=price, **json.loads(details))


def session_key(token):
    return hashlib.sha256(token.encode()).hexdigest()


@router.get("/api/state")
def read_state(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    now = int(time.time())
    token = request.cookies.get("tripflow", "")
    sid = session_key(token)
    with database() as q:
        if not token or not q("SELECT 1 FROM sessions WHERE sid=? AND touched>?",
                              sid, now - LIFETIME).fetchone():
            token = secrets.token_urlsafe(32)
            sid = session_key(token)
            q("INSERT INTO sessions VALUES (?,?)", sid, now)
        else:
            q("UPDATE sessions SET touched=? WHERE sid=?", now, sid)
        response.set_cookie("tripflow", token, httponly=True, samesite="strict",
                            secure=request.url.scheme == "https", max_age=LIFETIME)
        row = q("SELECT route_id,city FROM routes WHERE sid=?", sid).fetchone()
        if not row:
            return None
        columns = "SELECT code,name,city,category,lat,lon,price,details FROM places "
        route = q(columns + "JOIN route_items USING(snapshot) WHERE route_id=? ORDER BY position", row[0])
        saved = q(columns + "JOIN favorites USING(snapshot) WHERE sid=? ORDER BY name", sid)
        return dict(city=row[1], route=[unpack(r) for r in route], saved=[unpack(r) for r in saved])


@router.put("/api/state")
def write_state(state: State, request: Request):
    sid = session_key(request.cookies.get("tripflow", ""))
    for items in (state.route, state.saved):
        if len({p.id for p in items}) != len(items):
            raise HTTPException(422, "Повторяющийся объект")
    now = int(time.time())
    with database() as q:
        if not q("UPDATE sessions SET touched=? WHERE sid=? AND touched>?",
                 now, sid, now - LIFETIME).rowcount:
            raise HTTPException(401, "Откройте страницу заново")
        q("""INSERT INTO routes VALUES (?,?,?) ON CONFLICT(sid)
             DO UPDATE SET city=excluded.city""", secrets.token_hex(16), sid, state.city)
        rid = q("SELECT route_id FROM routes WHERE sid=?", sid).fetchone()[0]
        q("DELETE FROM route_items WHERE route_id=?", rid)
        q("DELETE FROM favorites WHERE sid=?", sid)
        for pos, place in enumerate(state.route, 1):
            q("INSERT INTO route_items VALUES (?,?,?)", rid, pos, save_place(q, place))
        for place in state.saved:
            q("INSERT INTO favorites VALUES (?,?)", sid, save_place(q, place))
    return {"ok": True}
