"""Явный запрос прокладки пути. GeoJSON использует порядок долгота, широта."""
import hashlib
import json
import math
import threading
import time
from typing import Annotated, Literal
from urllib.request import Request, urlopen

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from storage import cache_get, cache_put

router = APIRouter()
lock = threading.Lock()
last_call = 0.0
Location = tuple[Annotated[float, Field(ge=-180, le=180)], Annotated[float, Field(ge=-90, le=90)]]


class Path(BaseModel):
    mode: Literal["car", "walk"]
    points: list[Location] = Field(min_length=2, max_length=25)


def download(url):
    req = Request(url, headers={"User-Agent": "TripFlow/4.0 (educational travel planner)"})
    with urlopen(req, timeout=8) as response:
        return json.loads(response.read(4_000_000))


@router.post("/api/route")
def route(path: Path):
    global last_call
    profile = "car" if path.mode == "car" else "foot"
    coords = ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in path.points)
    key = profile + ":" + hashlib.sha256(coords.encode()).hexdigest()
    with lock:
        hit = cache_get(key)
        if hit:
            return hit
        if time.monotonic() - last_call < 1.05:
            raise HTTPException(429, "Повторите запрос через секунду")
        last_call = time.monotonic()
        try:
            url = f"https://routing.openstreetmap.de/routed-{profile}/route/v1/driving/{coords}"
            data = download(url + "?overview=full&geometries=geojson")
            first = data["routes"][0]
            line = first["geometry"]
            if line["type"] != "LineString" or len(line["coordinates"]) < 2:
                raise ValueError()
            legs = [leg["duration"] for leg in first["legs"]]
            if len(legs) != len(path.points) - 1:
                raise ValueError()
            result = dict(geometry=line, km=first["distance"]/1000,
                          minutes=math.ceil(first["duration"]/60), seconds=legs)
        except (OSError, KeyError, TypeError, IndexError, ValueError) as exc:
            raise HTTPException(503, "Дороги недоступны. Показана оценка по прямой") from exc
        cache_put(key, result, 86400)
        return result

