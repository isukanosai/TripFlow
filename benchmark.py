"""Локальная проверка чтения и записи на временной SQLite без внешней сети."""
from concurrent.futures import ThreadPoolExecutor
from time import perf_counter
from test_tripflow import TripTests


def bench():
    local = TripTests()
    try:
        local.setUp()
        def visit(_):
            user = TripTests()
            user.port, user.cookie = local.port, ""
            user.call()
            samples = []
            for i in range(10):
                for data in [local.state, None]:
                    start = perf_counter()
                    response = user.call(data=data)
                    samples.append((perf_counter()-start)*1000)
                    if data is None:
                        assert len(response["route"]) == 2
            return samples
        with ThreadPoolExecutor(4) as pool:
            times = sorted(sum(pool.map(visit, range(4)), []))
        print(f"requests={len(times)}, p50={times[39]:.1f} ms, p95={times[75]:.1f} ms, max={max(times):.1f} ms")
    finally:
        local.doCleanups()


if __name__ == "__main__":
    bench()

