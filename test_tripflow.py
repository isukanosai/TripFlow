"""Автономные испытания. python -m unittest -v"""
import json
import os
import sqlite3
from contextlib import closing
import tempfile
import threading
import time
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

import uvicorn
import main, routing, offers
from datetime import date,timedelta
import storage


class TripTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        for k, v in [('FILE', str(Path(temp.name)/'test.sqlite3')), ('URL', '')]:
            mock = patch.object(storage, k, v)
            mock.start()
            self.addCleanup(mock.stop)
        self.server = uvicorn.Server(uvicorn.Config(main.app, host="127.0.0.1", port=0, log_level="error"))
        thread = threading.Thread(target=self.server.run, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 4)
        self.addCleanup(setattr, self.server, 'should_exit', True)
        for _ in range(150):
            if self.server.started:
                break
            time.sleep(.04)
        self.assertTrue(self.server.started)
        self.port = self.server.servers[0].sockets[0].getsockname()[1]
        self.cookie = ""
        point = dict(name="Музей", id="f1", city="Казань", type="fun", lat=55.8, lon=49.1, price=0)
        hotel = dict(point, name="Отель", type="hotel", id="h1", price=4200)
        self.state = dict(city="Казань", route=[hotel, point], saved=[point])

    def call(self, path="/api/state", data=None, expected=200, method=None):
        c = HTTPConnection("127.0.0.1", self.port, timeout=8)
        try:
            c.request(method or ("GET" if data is None else "PUT"), path,
                      None if data is None else json.dumps(data).encode(),
                      {"Cookie":self.cookie, "Content-Type":"application/json"})
            r = c.getresponse()
            body = r.read()
            self.assertEqual(r.status, expected, path)
            if r.getheader("Set-Cookie"):
                self.cookie = r.getheader("Set-Cookie").split(";")[0]
            if "json" in r.getheader("Content-Type",""):
                return json.loads(body)
            return body
        finally:
            c.close()

    def test_ui(self):
        for url in ["/","/app.js","/app.css","/styles.css","/docs"]:
            self.assertTrue(self.call(url))
        self.assertEqual(self.call("/api/health")["status"],"ok")

    def test_public_files(self):
        for url in ["/.env","/main.py","/static/main.py","/schema.sql","/tripflow.sqlite3"]:
            self.call(url, expected=404)

    def test_restore(self):
        self.assertIsNone(self.call())
        self.call(data=self.state)
        storage.setup()
        doc = self.call()
        self.assertEqual([x["id"] for x in doc["route"]],["h1","f1"])
        self.assertEqual(doc["saved"][0]["price"],0)
        self.call(data=dict(self.state,route=[]))
        self.assertEqual(self.call()["route"],[])
        with closing(sqlite3.connect(storage.FILE)) as db:
            self.assertFalse(db.execute("PRAGMA foreign_key_check").fetchall())

    def test_isolation(self):
        self.call(data=self.state,expected=401)
        self.call()
        self.call(data=self.state)
        self.cookie = ""
        self.assertIsNone(self.call())

    def test_invalid(self):
        self.call()
        self.call(data=self.state)
        self.call(data=dict(self.state,route=self.state["route"]*2),expected=422)
        self.state["route"][0]["lat"]=125
        self.call(data=self.state,expected=422)
        self.assertEqual(self.call()["route"][0]["lat"],55.8)
        self.call("/api/places?city=x",expected=422)

    def test_cache(self):
        results = [[dict(lat="55.8",lon="49.1")],dict(elements=[dict(type="node",id=81,
                  lat=55.8,lon=49.1,tags={"name":"Test","tourism":"hotel"})])]
        with patch.object(main, "_get", side_effect=results) as get:
            for _ in range(2):
                response = self.call("/api/places?city=Kazan")
                self.assertEqual(response["items"][0]["type"],"hotel")
                storage.setup()
            self.assertEqual(get.call_count,2)
        storage.cache_put("expired", [], -1)
        self.assertIsNone(storage.cache_get("expired"))


    def example(self):
        self.call()
        ids = ["t5", "h7", "f7"]
        self.call(data=dict(self.state,route=[offers.catalog[k].model_dump() for k in ids]))
        return dict(start=str(date.today()+timedelta(days=1)),end=str(date.today()+timedelta(days=3)),
                    guests=2,rooms=1,ids=ids,total=10200,attempt="a"*32)

    def book(self, order, expected=200):
        return self.call("/api/bookings",order,expected,"POST")

    def test_booking(self):
        order = self.example()
        t = self.book(order)
        self.assertEqual(t["total"],10200)
        self.assertEqual([x["amount"] for x in t["lines"]],[1800,8400,0])
        self.assertTrue(t["demo"])
        self.assertEqual(self.book(order),t)
        self.call(data=dict(self.state,route=[]))
        storage.setup()
        self.assertEqual(self.call("/api/bookings"),[t])
        self.assertEqual(self.call("/api/bookings/"+t["code"]+"/cancel",{} ,method="POST"),{"cancelled":True})
        self.assertTrue(self.call("/api/bookings")[0]["cancelled"])

    def test_booking_isolation(self):
        self.call("/api/bookings",expected=401)
        t = self.book(self.example())
        self.cookie = ""
        self.call()
        self.assertEqual(self.call("/api/bookings"),[])
        self.call("/api/bookings/"+t["code"]+"/cancel",{},404,"POST")

    def test_booking_parameters(self):
        order = self.example()
        for change in [dict(rooms=3),dict(guests=0),dict(end=order["start"]),dict(rooms=0),
                       dict(start="2001-01-01"),dict(guests=11),dict(end=str(date.today()+timedelta(days=45)))]:
            self.book(dict(order,**change),422)
        self.book(dict(order,total=1),409)
        self.book(dict(order,ids=order["ids"][::-1]),409)
        self.assertFalse(self.call("/api/bookings"))
        self.assertEqual(self.book(dict(order,rooms=2,total=18600))["total"],18600)

    def test_private_fields(self):
        order = self.example()
        for key in ["name","email","card","cvc","expiry"]:
            self.book(dict(order,**{key:"secret-test-only"}),422)
        self.assertNotIn(b"secret-test-only",Path(storage.FILE).read_bytes())
        self.assertNotIn("card",main.app.openapi()["components"]["schemas"]["Booking"]["properties"])

    def test_unknown_price_and_free(self):
        order=self.example()
        obj=dict(self.state["route"][1],id="wiki-5",price=None)
        self.call(data=dict(self.state,route=[obj]))
        self.book(dict(order,ids=["wiki-5"],total=0,rooms=0),422)
        self.call(data=dict(self.state,route=[obj,offers.catalog["f7"].model_dump()]))
        t=self.book(dict(order,ids=["wiki-5","f7"],total=0,rooms=0))
        self.assertEqual(len(t["lines"]),1)
        self.assertEqual(t["total"],0)

    def test_roads(self):
        args=dict(points=[[49.27,55.6],[49.1,55.8]],mode="walk")
        data=dict(routes=[dict(duration=121,distance=300.0,legs=[dict(duration=121)],
                          geometry=dict(type="LineString",coordinates=args["points"]))])
        with patch.object(routing,"last_call",0),patch.object(routing,"download",return_value=data) as get:
            for _ in range(2):
                result=self.call("/api/route",args,method="POST")
                self.assertEqual(result["minutes"],3)
                self.assertEqual(result["km"],.3)
            self.assertIn("routed-foot",get.call_args.args[0])
            self.assertEqual(get.call_count,1)
        for points in [[],[[0,0]],[[1,99],[1,1]],[[1,1]]*26]:
            self.call("/api/route",dict(args,points=points),422,"POST")

    def test_road_service_failure(self):
        with patch.object(routing,"last_call",0),patch.object(routing,"download",side_effect=OSError):
            self.call("/api/route",dict(mode="car",points=[[1,1],[2,2]]),503,"POST")

    def test_backup(self):
        with patch.object(main, "_get", side_effect=[OSError(),dict(results=[dict(latitude=55.8,longitude=49.1)]),
                ValueError(),dict(query=dict(geosearch=[dict(pageid=8,lat=55.8,lon=49.1,title="Музей")]))]):
            response=self.call("/api/places?city=Kazan")
            self.assertEqual(response["items"][0]["id"],"wiki-8")
            self.assertIsNone(response["items"][0]["price"])

    def test_catalog(self):
        self.assertEqual(len(offers.catalog),56)
        for city in {p.city for p in offers.catalog.values()}:
            self.assertEqual({p.type for p in offers.catalog.values() if p.city==city},{"hotel","fun","transport"})

    def test_partners(self):
        from urllib.parse import quote
        def partner(url):
            if "bad.test" in url:
                raise OSError()
            return [self.state["route"][0],dict(id="invalid"),self.state["route"][0]]
        with patch.object(offers,"sources",["https://a.test/catalog","https://bad.test"]),patch.object(offers,"fetch",side_effect=partner):
            result=self.call("/api/offers?city="+quote("Казань"))
            self.assertEqual(len(result["items"]),6)
            self.assertEqual(result["failed"],1)
            self.assertTrue(result["items"][-1]["id"].startswith("partner-"))

    def test_photographs(self):
        manifest=json.loads((storage.ROOT/'photos.json').read_text(encoding="utf-8-sig"))
        self.assertEqual(len({manifest[x]['file'] for x in offers.catalog}),56)
        for img in manifest.values():
            self.assertTrue(img['source'].startswith('https://'))
            self.assertTrue(img['author'] and img['license'])
            data=self.call('/photos/'+img['file']+'.jpg')
            self.assertTrue(data.startswith(bytes.fromhex('ffd8')) and data.endswith(bytes.fromhex('ffd9')))
        self.call('/photos/../main.py',expected=404)

    def test_map_config(self):
        key=Path(storage.FILE).with_suffix('.key')
        with patch.object(main,'LOCAL_KEY',key),patch.object(main,'YANDEX_MAPS_API_KEY',''):
            self.assertEqual(self.call('/api/config')['map_provider'],'Yandex Widget')
            key.write_text('local-test',encoding='ascii')
            self.assertEqual(self.call('/api/config')['yandex_maps_api_key'],'local-test')
            with patch.object(main,'YANDEX_MAPS_API_KEY','explicit-test'):
                self.assertEqual(self.call('/api/config')['yandex_maps_api_key'],'explicit-test')
            self.call('/yandex-js.key',expected=404)

    def test_map_local_only(self):
        from starlette.requests import Request
        key=Path(storage.FILE).with_suffix('.key')
        key.write_text('unit-test',encoding='ascii')
        with patch.object(main,'LOCAL_KEY',key),patch.object(main,'YANDEX_MAPS_API_KEY',''):
            for host,client,site in [(b'app.example.test','127.0.0.1',b'same-origin'),
                                    (b'localhost','192.0.2.1',b'same-origin'),
                                    (b'localhost','127.0.0.1',b'cross-site')]:
                request=Request(dict(type='http',scheme='http',path='/api/config',query_string=b'',
                    headers=[(b'host',host),(b'sec-fetch-site',site)],client=(client,111)))
                self.assertEqual(main.map_key(request),'')

    def test_customer_interface(self):
        page=self.call('/').decode('utf-8')
        for label in ['Экспорт JSON', 'exportBtn', 'OSRM', 'id="diagnostics"', 'без ключа']:
            self.assertNotIn(label,page)
        self.assertIn('К бронированию',page)
        self.assertIn('id="saveStatus"',page)
        self.assertEqual(self.call('/api/health')['version'],main.app.version)
