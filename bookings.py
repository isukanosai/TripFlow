"""Учебные брони. Контакты и платёжные данные не входят в контракт."""
import json
import secrets
import time
from datetime import date, datetime, timezone

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from offers import catalog
from storage import database, session_key, LIFETIME

router = APIRouter(prefix="/api/bookings", tags=["Учебные брони"])


class Booking(BaseModel):
    model_config = ConfigDict(extra="forbid")
    attempt: str = Field(pattern=r"^[a-f0-9]{32}$")
    start: date
    end: date
    guests: int = Field(strict=True, ge=1, le=10)
    rooms: int = Field(strict=True, ge=0, le=10)
    ids: list[str] = Field(min_length=1, max_length=500)
    total: int = Field(strict=True, ge=0)


def session(q, request):
    sid = session_key(request.cookies.get("tripflow", ""))
    now = int(time.time())
    if not q("UPDATE sessions SET touched=? WHERE sid=? AND touched>?",
             now, sid, now-LIFETIME).rowcount:
        raise HTTPException(401, "Обновите страницу для восстановления сессии")
    return sid


def receipt(row):
    return dict(json.loads(row[0]), cancelled=bool(row[1]))


@router.get("")
def history(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with database() as q:
        sid = session(q, request)
        return [receipt(r) for r in q("""SELECT voucher,cancelled FROM bookings
            WHERE sid=? ORDER BY created DESC LIMIT 100""", sid)]


@router.post("")
def create(order: Booking, request: Request):
    with database() as q:
        sid = session(q, request)
        prev = q("SELECT voucher,cancelled FROM bookings WHERE sid=? AND attempt=?",
                 sid, order.attempt).fetchone()
        if prev:
            return receipt(prev)
        nights = (order.end - order.start).days
        if not 1 <= nights <= 30 or order.start < date.today():
            raise HTTPException(422, "Выберите будущую поездку на срок от 1 до 30 ночей")
        rows = q("""SELECT code,places.city,name,category,price FROM routes
            JOIN route_items USING(route_id) JOIN places USING(snapshot)
            WHERE sid=? ORDER BY position""", sid).fetchall()
        changed = HTTPException(409, "План изменился. Обновите страницу и проверьте маршрут")
        if [r[0] for r in rows] != order.ids:
            raise changed
        hotel = any(r[3] == 'hotel' and r[4] is not None for r in rows)
        if (hotel and not 1 <= order.rooms <= order.guests) or (not hotel and order.rooms):
            raise HTTPException(422, "Проверьте число номеров")
        lines = []
        for item_id, city, name, category, price in rows:
            ref = catalog.get(item_id)
            if ref and (city, name, category, price) != (ref.city, ref.name, ref.type, ref.price):
                raise changed
            qty = nights * order.rooms if category == "hotel" else order.guests
            if price is not None:
                lines.append(dict(city=city, name=name, price=price, quantity=qty, amount=qty*price))
        if not lines:
            raise HTTPException(422, "У выбранных мест нет тарифов")
        total = sum(item["amount"] for item in lines)
        if total != order.total:
            raise changed
        code = 'TF-' + secrets.token_hex(6).upper()
        voucher = dict(code=code, demo=True, notice="Учебный пример. Недействительно для поездки. Списаний нет.",
                       created=datetime.now(timezone.utc).isoformat(), start=order.start.isoformat(),
                       end=order.end.isoformat(), guests=order.guests, rooms=order.rooms,
                       lines=lines, total=total, currency="RUB")
        q("""INSERT INTO bookings(code,sid,attempt,created,voucher,cancelled)
             VALUES (?,?,?,?,?,0)""", code, sid, order.attempt, time.time_ns()//1000,
          json.dumps(voucher, ensure_ascii=False))
        return dict(voucher, cancelled=False)


@router.post("/{code}/cancel")
def cancel(code: str, request: Request):
    with database() as q:
        sid = session(q, request)
        if not q("UPDATE bookings SET cancelled=1 WHERE code=? AND sid=?", code, sid).rowcount:
            raise HTTPException(404, "Бронь не найдена")
        return {"cancelled": True}

