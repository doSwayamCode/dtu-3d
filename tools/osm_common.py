"""Shared helpers: load the raw OSM exports, merge them, project to local metres."""
import json, math, os

RAW = os.path.join(os.path.dirname(__file__), '..', 'raw')

# Projection origin = centre of DTU's OSM campus outline (set after loading boundary).
LAT0 = 28.7499472   # Wikipedia coordinate for DTU, refined below
LON0 = 77.1170278


def m_per_deg(lat):
    p = math.radians(lat)
    mlat = 111132.92 - 559.82 * math.cos(2 * p) + 1.175 * math.cos(4 * p)
    mlon = 111412.84 * math.cos(p) - 93.5 * math.cos(3 * p)
    return mlat, mlon


def set_origin(lat, lon):
    global LAT0, LON0
    LAT0, LON0 = lat, lon


def proj(lat, lon):
    """lat/lon -> (x east, z south) metres. three.js: north is -z."""
    mlat, mlon = m_per_deg(LAT0)
    return ((lon - LON0) * mlon, -(lat - LAT0) * mlat)


def load_elements():
    files = ['osm_a.json', 'osm_b_boundary.json', 'osm_b_buildings.json',
             'osm_b_highways.json', 'osm_b_land.json', 'osm_b_pois.json']
    merged = {}
    for f in files:
        d = json.load(open(os.path.join(RAW, f)))
        for e in d.get('elements', []):
            key = (e['type'], e['id'])
            old = merged.get(key)
            # Prefer the record with more tags, then the one with geometry.
            if old is None or len(e.get('tags') or {}) > len(old.get('tags') or {}) or \
               ('geometry' in e and 'geometry' not in old):
                merged[key] = e
    return list(merged.values())


def way_coords(e):
    g = e.get('geometry') or []
    return [(p['lat'], p['lon']) for p in g if p and 'lat' in p]
