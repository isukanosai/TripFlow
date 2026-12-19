"""Агрегация локальных тарифов и необязательных совместимых JSON-источников."""
import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from fastapi import APIRouter, Query

from storage import ROOT, Place, cache_get, cache_put

router = APIRouter()
catalog = {p["id"]: Place.model_validate(p) for p in json.loads(
    (ROOT / "offers.json").read_text(encoding="utf-8-sig"))}
sources = [s.strip() for s in os.getenv("TRIPFLOW_SOURCES", "").split(",") if s.strip()][:5]


def fetch(url):
    with urlopen(Request(url, headers={"Accept": "application/json"}), timeout=4) as res:
        return json.loads(res.read(2_000_000))["items"]


def load(url, city):
    # Адрес задаёт только администратор. Пользователь передаёт название города.
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname or parts.fragment or parts.username:
        raise ValueError("Ожидается HTTPS-адрес источника")
    prefix = hashlib.sha256(url.encode()).hexdigest()[:12]
    key = f"offers:{prefix}:{city}"
    cached = cache_get(key)
    if cached is not None:
        return cached
    raw = fetch(url + ("&" if parts.query else "?") + urlencode({"city": city}))
    result = []
    for row in raw[:60]:
        try:
            offer = Place.model_validate(row)
            if offer.city.casefold() != city.casefold() or offer.price is None:
                continue
            code = hashlib.sha256((city+":"+offer.id).encode()).hexdigest()[:20]
            result.append(dict(offer.model_dump(), id=f"partner-{prefix}-{code}", city=city,
                               source=parts.hostname, tag="Партнёр · " + parts.hostname))
        except (ValueError, TypeError):
            continue
    cache_put(key, result, 900)
    return result


@router.get("/api/offers")
def offers(city: str = Query(min_length=2, max_length=100)):
    city = city.strip()
    data = {k: p.model_dump() for k, p in catalog.items() if p.city.casefold() == city.casefold()}
    failed = 0
    if sources:
        with ThreadPoolExecutor(max_workers=5) as pool:
            responses = [pool.submit(load, url, city) for url in sources]
            for response in responses:
                try:
                    for p in response.result():
                        data[p["id"]] = p
                except (OSError, KeyError, TypeError, ValueError):
                    failed += 1
    return dict(items=list(data.values()), connected=len(sources)-failed, failed=failed)

