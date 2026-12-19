CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY NOT NULL,
    touched BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS routes (
    route_id TEXT PRIMARY KEY NOT NULL,
    sid TEXT NOT NULL UNIQUE REFERENCES sessions(sid) ON DELETE CASCADE,
    city TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS places (
    snapshot TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('hotel','fun','transport')),
    lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
    lon DOUBLE PRECISION NOT NULL CHECK (lon BETWEEN -180 AND 180),
    price INTEGER CHECK (price >= 0),
    details TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS route_items (
    route_id TEXT NOT NULL REFERENCES routes(route_id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position > 0),
    snapshot TEXT NOT NULL REFERENCES places(snapshot),
    PRIMARY KEY (route_id, position),
    UNIQUE (route_id, snapshot)
);
CREATE TABLE IF NOT EXISTS favorites (
    sid TEXT NOT NULL REFERENCES sessions(sid) ON DELETE CASCADE,
    snapshot TEXT NOT NULL REFERENCES places(snapshot),
    PRIMARY KEY (sid, snapshot)
);
CREATE TABLE IF NOT EXISTS geo_cache (
    cache_key TEXT PRIMARY KEY NOT NULL,
    expires BIGINT NOT NULL,
    payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bookings (
    code TEXT PRIMARY KEY NOT NULL,
    sid TEXT NOT NULL REFERENCES sessions(sid) ON DELETE CASCADE,
    attempt TEXT NOT NULL,
    created BIGINT NOT NULL,
    voucher TEXT NOT NULL,
    cancelled INTEGER NOT NULL CHECK (cancelled IN (0,1)),
    UNIQUE (sid, attempt)
);
