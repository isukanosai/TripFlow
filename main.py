"""TripFlow FastAPI backend. Dynamic POI discovery uses OpenStreetMap / Overpass."""
from __future__ import annotations
import threading, asyncio, json, os, time, urllib.parse, urllib.request
from pathlib import Path
from typing import Any
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")
YANDEX_MAPS_API_KEY = os.getenv("YANDEX_MAPS_API_KEY", "").strip()
import storage, bookings, routing, offers

@asynccontextmanager
async def startup(app):
    storage.setup()
    yield

app = FastAPI(title="TripFlow API", version="4.2.0", lifespan=startup)
app.mount("/photos", StaticFiles(directory=ROOT / "photos"), name="photos")
app.include_router(storage.router)
app.include_router(bookings.router)
app.include_router(routing.router)
app.include_router(offers.router)

@app.get("/app.js")
def client():
    return FileResponse(ROOT / "app.js", media_type="text/javascript")

@app.get("/app.css")
def map_style():
    return FileResponse(ROOT / "app.css", media_type="text/css")

@app.get("/styles.css")
def styles():
    return FileResponse(ROOT / "styles.css", media_type="text/css")

def _get(url: str, data: bytes | None = None, content_type: str = "application/json") -> Any:
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "TripFlow/4.1 (educational travel planner)", "Content-Type": content_type})
    with urllib.request.urlopen(req, timeout=4) as r:
        raw = r.read().decode("utf-8")
    return json.loads(raw)

geo_lock = threading.Lock()
geo_last = 0.0


def _geocode(city: str) -> dict[str, Any]:
    key = "geo:" + city.casefold()
    cached = storage.cache_get(key)
    if cached is not None:
        return cached
    query = urllib.parse.urlencode({"q": city, "format": "jsonv2", "limit": 1})
    global geo_last
    with geo_lock:
        cached = storage.cache_get(key)
        if cached is not None:
            return cached
        time.sleep(max(0, 1.05 - (time.monotonic() - geo_last)))
        geo_last = time.monotonic()
        try:
            data = _get("https://nominatim.openstreetmap.org/search?" + query)
        except (OSError, ValueError):
            url = "https://geocoding-api.open-meteo.com/v1/search?name=" + urllib.parse.quote(city)
            hits = _get(url + "&count=1&language=ru&format=json").get("results", [])
            data = [{"lat": p["latitude"], "lon": p["longitude"]} for p in hits]
    if not data:
        raise HTTPException(404, f"Не удалось найти город «{city}». Проверьте написание.")
    item = {"lat": float(data[0]["lat"]), "lon": float(data[0]["lon"]), "display_name": data[0].get("display_name", city)}
    storage.cache_put(key, item, 86400)
    return item

def _overpass(lat: float, lon: float) -> list[dict[str, Any]]:
    key = f"poi:{lat:.3f}:{lon:.3f}"
    cached = storage.cache_get(key)
    if cached is not None:
        return cached
    area = f"(around:5000,{lat:.5f},{lon:.5f})"
    query = ('[out:json][timeout:8];('
             f'nwr{area}[tourism][name];nwr{area}[railway=station][name];'
             f'nwr{area}[leisure=park][name];);out center 300;')
    try:
        data = _get("https://overpass-api.de/api/interpreter?" + urllib.parse.urlencode({"data": query}))
        items = data["elements"]
        if not items:
            raise ValueError()
    except (OSError, KeyError, TypeError, ValueError):
        params = dict(action="query", list="geosearch", gscoord=f"{lat}|{lon}",
                      gsradius=5000, format="json")
        try:
            data = _get("https://ru.wikipedia.org/w/api.php?" + urllib.parse.urlencode(params))
            items = [dict(type="wiki", id=p["pageid"], lat=p["lat"], lon=p["lon"],
                          tags={"name": p["title"], "website": "https://ru.wikipedia.org/?curid=" + str(p["pageid"])})
                     for p in data["query"]["geosearch"]]
        except (OSError, KeyError, TypeError, ValueError) as exc:
            raise HTTPException(503, "Поиск мест временно недоступен") from exc
    storage.cache_put(key, items, 21600)
    return items


def _classify(tags: dict[str, str]) -> str:
    if tags.get("tourism") in {"hotel", "hostel", "guest_house", "motel", "apartment", "chalet", "alpine_hut"} or tags.get("building") == "hotel":
        return "hotel"
    if tags.get("railway") in {"station", "halt"} or tags.get("aeroway") in {"aerodrome", "terminal"} or tags.get("amenity") in {"bus_station", "ferry_terminal"}:
        return "transport"
    return "fun"

def _name(tags: dict[str, str]) -> str:
    return tags.get("name:ru") or tags.get("name") or tags.get("official_name") or tags.get("brand") or "Объект без названия"

@app.get("/")
def home():
    return FileResponse(ROOT / "index.html")

LOCAL_KEY = Path.home() / "Documents" / "Codex" / ".tripflow" / "yandex-js.key"


def map_key(request: Request):
    # A hosted service must explicitly supply its own browser key.
    if YANDEX_MAPS_API_KEY:
        return YANDEX_MAPS_API_KEY
    local = {"127.0.0.1", "localhost", "::1"}
    if (not request.client or request.client.host not in local
            or request.url.hostname not in local
            or request.headers.get("sec-fetch-site", "same-origin") not in {"same-origin", "none"}):
        return ""
    try:
        return LOCAL_KEY.read_text(encoding="ascii").strip()
    except (OSError, UnicodeError):
        return ""


@app.get("/api/config")
def config(request: Request, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    key = map_key(request)
    return {"yandex_maps_api_key": key, "map_provider": "Yandex Maps" if key else "Yandex Widget"}


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "TripFlow", "version": app.version}

@app.get("/api/places")
async def places(city: str = Query(min_length=2, max_length=100)):
    city = city.strip()
    if len(city) < 2:
        raise HTTPException(422, "Введите название города")
    try:
        geo = await asyncio.to_thread(_geocode, city)
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503, "Не удалось найти город. Попробуйте ещё раз позже") from exc
    elements = await asyncio.to_thread(_overpass, geo["lat"], geo["lon"])
    output = []
    for el in elements:
        tags = el.get("tags", {})
        coords = el.get("center") or el
        if "lat" not in coords or "lon" not in coords:
            continue
        name = _name(tags)
        if name == "Объект без названия":
            continue
        typ = _classify(tags)
        kind = tags.get('tourism') or tags.get('historic') or tags.get('amenity') or tags.get('leisure')
        label = {'hotel':'Отель','hostel':'Хостел','guest_house':'Гостевой дом','museum':'Музей',
                 'gallery':'Галерея','apartment':'Апартаменты','viewpoint':'Смотровая площадка',
                 'park':'Парк','artwork':'Арт-объект','zoo':'Зоопарк','theme_park':'Парк развлечений',
                 'monument':'Памятник','memorial':'Мемориал','attraction':'Достопримечательность'}
        section = {'hotel':'Проживание','transport':'Транспорт','fun':'Досуг'}[typ]
        output.append({
            "id": f"osm-{el.get('type')}-{el.get('id')}", "city": city, "type": typ,
            "name": name, "subtitle": label.get(kind, "Станция" if typ=="transport" else "Место на карте"),
            "price": None, "lat": float(coords["lat"]), "lon": float(coords["lon"]),
            "emoji": "🏨" if typ == "hotel" else "🚉" if typ == "transport" else "📍",
            "rating": None, "tag": section, "features": tags.get("description", ""),
            "access": {"yes":"Доступно для колясок","no":"Недоступно для колясок","limited":"Частично доступно"}.get(tags.get("wheelchair"), "Не указано"), "source": "OpenStreetMap", "website": tags.get("website") or tags.get("contact:website") or ""
        })
        if el.get("type") == "wiki":
            output[-1].update(id=f"wiki-{el['id']}", tag="Википедия", source="Википедия",
                              subtitle="Место поблизости")
    # Remove duplicate names/coordinates and cap response size for map performance.
    unique, seen = [], set()
    for item in output:
        k = (item["name"].casefold(), round(item["lat"], 5), round(item["lon"], 5))
        if k not in seen:
            seen.add(k); unique.append(item)
    return {"city": city, "center": {"lat": geo["lat"], "lon": geo["lon"]}, "count": len(unique[:500]), "items": unique[:500], "source": unique[0]["source"] if unique else "OpenStreetMap"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=int(os.getenv("PORT", "8000")), reload=False)

