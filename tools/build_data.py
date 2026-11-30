"""Build src/campus.json for DTU Simulator from real map data.

Sources (all open data):
  - OpenStreetMap (ODbL) exports of the DTU campus area (two independent pulls, merged by element id)
  - Overture Maps buildings (footprints that OSM ways above lack, e.g. the academic complex south of the OAT)
  - Student-made DTU map POIs (DTU-Naksha / DTU-Maps) for a few places OSM does not name (Mic Mac, Mini OAT, Main Gate...)

Coordinates: metres, x = east, z = south (three.js: north is -z). Origin = centroid of OSM campus outline.
"""
import json, math, os, random
from shapely.geometry import Polygon, LineString, Point, MultiPolygon
from shapely.ops import unary_union, nearest_points
from shapely.validation import make_valid
from osm_common import load_elements, way_coords, set_origin, proj, RAW

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'src', 'campus.json')
random.seed(1941)  # the year Delhi Polytechnic was founded

els = load_elements()
ways = {e['id']: e for e in els if e['type'] == 'way'}
nodes = [e for e in els if e['type'] == 'node']

# ---------------------------------------------------------------- origin + boundary
CAMPUS_WAY = 111212532
bll = way_coords(ways[CAMPUS_WAY])
cpoly = Polygon([(lon, lat) for lat, lon in bll])
set_origin(cpoly.centroid.y, cpoly.centroid.x)
ORIGIN = [round(cpoly.centroid.y, 7), round(cpoly.centroid.x, 7)]

def P(lat, lon):
    x, z = proj(lat, lon)
    return (round(x, 2), round(z, 2))

def poly_of(e):
    c = [P(*p) for p in way_coords(e)]
    if len(c) < 4 or c[0] != c[-1]:
        return None
    g = make_valid(Polygon(c))
    if isinstance(g, MultiPolygon):
        g = max(g.geoms, key=lambda q: q.area)
    if not isinstance(g, Polygon) or g.area < 1:
        return None
    return g

BOUND = poly_of(ways[CAMPUS_WAY])
AOI = BOUND.buffer(140, join_style=2)          # context ring rendered around campus
print('campus area %.0f m2 = %.1f acres' % (BOUND.area, BOUND.area / 4046.86))

def ring(g, nd=1):
    pts = list(g.exterior.coords)[:-1]
    if g.exterior.is_ccw:            # store clockwise in x/z-south space consistently
        pts = pts[::-1]
    return [[round(x, nd), round(z, nd)] for x, z in pts]

def holes(g, nd=1):
    return [[[round(x, nd), round(z, nd)] for x, z in list(h.coords)[:-1]] for h in g.interiors]

# ---------------------------------------------------------------- student POIs (lat/lon)
naksha = {p['name']: P(p['lat'], p['lon']) for p in json.load(open(os.path.join(RAW, 'naksha_pois.json')))}
osm_nodes = {}
for n in nodes:
    nm = (n.get('tags') or {}).get('name')
    if nm:
        osm_nodes[nm] = P(n['lat'], n['lon'])

# ---------------------------------------------------------------- land areas
areas = []
water_polys, pitch_polys, field_polys = [], [], []
for e in ways.values():
    t = e.get('tags') or {}
    g = None
    kind = None
    if t.get('natural') == 'water':
        kind = 'water'
    elif t.get('leisure') == 'pitch':
        kind = {'tennis': 'tennis', 'basketball': 'basketball', 'badminton': 'court', 'soccer': 'football'}.get(t.get('sport'), 'court')
    elif t.get('leisure') in ('park', 'playground', 'garden'):
        kind = 'park'
    elif t.get('landuse') == 'recreation_ground':
        kind = 'sportsground'
    elif t.get('leisure') == 'track' or t.get('highway') == 'path' and e['id'] == 734289304:
        kind = 'track'
    if not kind:
        continue
    g = poly_of(e)
    if g is None or not g.intersects(AOI):
        continue
    g = g.intersection(AOI)
    if g.is_empty or not isinstance(g, Polygon):
        continue
    if kind == 'water':
        water_polys.append(g)
    elif kind in ('tennis', 'basketball', 'court', 'football'):
        pitch_polys.append(g)
    elif kind in ('track', 'sportsground', 'park'):
        field_polys.append(g)
    areas.append({'k': kind, 'p': ring(g), 'h': holes(g), 'n': t.get('name')})

# The running track around the football ground is drawn by OSM as a closed path (way 734289304).
track_poly = None
if 734289304 in ways:
    tl = poly_of(ways[734289304])
    if tl is not None:
        track_poly = tl
        inner = tl.buffer(-7.5)
        trk = tl.difference(inner)
        if isinstance(trk, Polygon):
            areas.append({'k': 'track', 'p': ring(trk), 'h': holes(trk), 'n': 'Running Track'})
            areas.append({'k': 'football', 'p': ring(inner), 'h': [], 'n': None})
print('areas', len(areas), 'water', len(water_polys), 'pitches', len(pitch_polys))

# ---------------------------------------------------------------- buildings
SKIP_BUILDINGS = {
    1564532230,  # OAT seating tagged building=yes -> modelled as amphitheatre steps instead
    1549671761,  # "Wind Tunnel Lab" tag on a 157 m2 kiosk; two student maps put the lab by the sports complex
}
named_style = {
    'Admin Block': ('sandstone', 4), 'Science Block': ('sand', 4), 'Raj Soin Hall': ('white', 2),
    'CVR Hostel': ('brick', 4), 'JCB Hostel': ('brick', 4), 'VMH Hostel': ('brick', 4), 'VVS Hostel': ('brick', 4),
    'BCH Hostel': ('brick', 4), 'HJB Hostel': ('brick', 4), 'Sister Nivedita Hostel': ('brick', 4),
    'VLB Hostel': ('white', 12),
    'APJ Hostel': ('white', 10),             # opened July 2022 with VLB; floor count estimated            # Virangana Lakshmibai: 12-storey hostel opened July 2022
    'Academic Block - 4': ('sand', 8), 'Academic Block -3': ('sand', 8),
    'DTU Gymnasium': ('sand', 3), 'Indoor Badminton Court': ('sand', 3),
    'Department of Mechanical Engineering': ('sand', 3), 'Department of Design (DOD)': ('white', 3),
    'Pragya Bhawan': ('sand', 4), 'SPS 9-12': ('sand', 2), 'SPS 13': ('sand', 1), 'SPS 14': ('sand', 1),
    'SPS Classrooms': ('sand', 1), 'Training and Placement Cell': ('sand', 3), 'DTU Canteen': ('sand', 1),
    'DTU HealthCare Facility': ('white', 2), 'DTU Guest House': ('white', 3),
}
for nm in ('ABH Block 1', 'ABH Block 2', 'ABH Block 3', 'ABH Block 4'):
    named_style[nm] = ('brick', 4)

raw_b = []
for e in ways.values():
    t = e.get('tags') or {}
    if 'building' not in t or e['id'] in SKIP_BUILDINGS:
        continue
    g = poly_of(e)
    if g is None or not g.intersects(AOI):
        continue
    raw_b.append({'g': g, 'name': t.get('name'), 'levels': t.get('building:levels'), 'src': 'osm', 'id': e['id']})

g = poly_of(ways[1117974333])   # 'APJ Hostel' (tourism=hostel area in OSM)
raw_b.append({'g': g, 'name': 'APJ Hostel', 'levels': None, 'src': 'osm', 'id': 1117974333})

# Overture footprints that OSM ways above do not already cover
ov_added = 0
for o in json.load(open(os.path.join(RAW, 'overture.json'))):
    gj = o['g']
    polys = [gj['coordinates']] if gj['type'] == 'Polygon' else gj['coordinates']
    for pc in polys:
        g = make_valid(Polygon([P(lat, lon) for lon, lat in pc[0]]))
        if isinstance(g, MultiPolygon):
            g = max(g.geoms, key=lambda q: q.area)
        if not isinstance(g, Polygon) or g.area < 9 or not BOUND.buffer(-1).contains(g.centroid):
            continue
        if any(g.intersects(poly_of(ways[w]).buffer(2)) for w in (792076707, 965246600, 1564532230)):
            continue  # OAT stage/seating are modelled separately
        cover = sum(g.intersection(b['g']).area for b in raw_b if b['g'].intersects(g)) / g.area
        if cover > 0.2:
            continue
        if any(g.centroid.within(a) for a in pitch_polys + water_polys):
            continue
        raw_b.append({'g': g, 'name': None, 'levels': None, 'src': o['src'], 'id': o['id']})
        ov_added += 1
print('overture footprints added', ov_added)

# drop unnamed "buildings" sitting on courts/water (tennis-court fences mapped as buildings)
raw_b = [b for b in raw_b if b['name'] or not any(b['g'].centroid.within(a) for a in pitch_polys + water_polys)]

buildings = []
lib_pt = Point(osm_nodes['DTU Library'])
acad_complex = None
for b in raw_b:
    g = b['g']
    inside = BOUND.contains(g.centroid)
    name = b['name']
    style, lv = named_style.get(name, (None, None))
    if b['levels'] and b['levels'] not in ('0',) and lv is None:
        try:
            lv = int(float(b['levels']))
        except ValueError:
            pass
    if g.contains(lib_pt):
        name, style, lv = 'Central Library', 'library', 3
    if not inside:
        style = 'ctx'
        rnd = random.Random(str(b['id']))
        lv = lv or (rnd.choice([2, 3, 3, 4, 4]) if g.area > 60 else 1)
    if style is None:
        if g.area > 9000 and inside:
            style, lv = 'sand', 3
            name = name or 'Academic Complex'
            acad_complex = g
        elif inside and g.area < 70:
            style = 'shed'
        else:
            style = 'sand'
    if lv is None:
        a = g.area
        lv = 1 if a < 120 else 2 if a < 900 else 3
    if name in ('CVR Hostel', 'JCB Hostel', 'VMH Hostel', 'VVS Hostel', 'BCH Hostel'):
        court = g.buffer(-11, join_style=2)          # old boys' hostels are brick rings around a courtyard
        if isinstance(court, Polygon) and court.area > 120:
            g = Polygon(g.exterior.coords, [court.exterior.coords])
            b['g'] = g
    h = lv * 3.5 + (0.6 if style != 'shed' else 0)
    if style == 'shed':
        h = 3.2
    buildings.append({'n': name, 's': style, 'h': round(h, 1), 'lv': lv, 'p': ring(g), 'o': holes(g),
                      'in': inside, '_g': g})
print('buildings', len(buildings), 'campus', sum(b['in'] for b in buildings))

# ---------------------------------------------------------------- roads
WIDTH = {'motorway': 18, 'trunk': 16, 'primary': 14, 'secondary': 14, 'tertiary': 9, 'unclassified': 6,
         'residential': 6, 'service': 5, 'living_street': 5, 'track': 3.5, 'footway': 2.5, 'path': 2.5,
         'pedestrian': 4, 'cycleway': 2.5, 'steps': 2}
roads = []
road_lines = []
for e in ways.values():
    t = e.get('tags') or {}
    hw = t.get('highway')
    if not hw or hw not in WIDTH or e['id'] == 734289304:
        continue
    c = [P(*p) for p in way_coords(e)]
    if len(c) < 2:
        continue
    ln = LineString(c)
    if not ln.intersects(AOI):
        continue
    clipped = ln.intersection(AOI)
    parts = [clipped] if clipped.geom_type == 'LineString' else list(getattr(clipped, 'geoms', []))
    w = WIDTH[hw]
    if t.get('width'):
        try:
            w = max(2.0, min(20.0, float(str(t['width']).split()[0])))
        except ValueError:
            pass
    for part in parts:
        if part.geom_type != 'LineString' or part.length < 1:
            continue
        inside = BOUND.buffer(2).contains(part.centroid)
        kind = 'path' if hw in ('footway', 'path', 'pedestrian', 'cycleway', 'steps', 'track') else 'road'
        roads.append({'k': kind, 'w': w, 'p': [[round(x, 1), round(z, 1)] for x, z in part.coords],
                      'n': t.get('name'), 'in': inside})
        if inside:
            road_lines.append(part)
print('roads', len(roads))
ROADS_U = unary_union(road_lines)

# ---------------------------------------------------------------- main gate
gate_pt = Point(naksha['Main Gate'])
bnd_line = BOUND.exterior
d = bnd_line.project(gate_pt)
gp = bnd_line.interpolate(d)
ga = bnd_line.interpolate(max(0, d - 1))
gb = bnd_line.interpolate(d + 1)
gate_angle = math.atan2(gb.y - ga.y, gb.x - ga.x)
# snap gate along the boundary onto the road that enters there
best = None
for r in roads:
    ln = LineString(r['p'])
    if ln.intersects(bnd_line) and ln.distance(gp) < 40:
        ip = ln.intersection(bnd_line)
        ip = ip if ip.geom_type == 'Point' else list(ip.geoms)[0]
        dd = ip.distance(gp)
        if best is None or dd < best[0]:
            best = (dd, ip, r['w'])
if best:
    gp = best[1]
GATE = {'x': round(gp.x, 1), 'z': round(gp.y, 1), 'a': round(gate_angle, 4), 'w': 14}
print('gate', GATE, 'snapped from', naksha['Main Gate'], 'dist %.1f' % (best[0] if best else -1))

# spawn: on the gate road, ~25 m inside, facing into campus
inward = (-math.sin(gate_angle), math.cos(gate_angle))
probe = Point(gp.x + inward[0] * 10, gp.y + inward[1] * 10)
if not BOUND.contains(probe):
    inward = (-inward[0], -inward[1])
sx, sz = gp.x + inward[0] * 25, gp.y + inward[1] * 25
SPAWN = {'x': round(sx, 1), 'z': round(sz, 1), 'yaw': round(math.atan2(-inward[0], -inward[1]), 3)}
print('spawn', SPAWN)

# ---------------------------------------------------------------- obstacles (for walk collision)
solid = [b['_g'] for b in buildings if b['in']] + [w for w in water_polys if BOUND.intersects(w)]
SOLID_U = unary_union(solid)

def free(pt, margin=1.2):
    return BOUND.buffer(-1.5).contains(pt) and SOLID_U.distance(pt) > margin

# ---------------------------------------------------------------- landmarks
def bld(name):
    for b in buildings:
        if b['n'] == name:
            return b
    raise KeyError(name)

def area_named(name):
    for a in areas:
        if a.get('n') == name:
            return Polygon(a['p'])
    raise KeyError(name)

def stand_point(geom, prefer=None, dist=7):
    """Walkable point near a footprint, preferring the side closest to a road."""
    ringg = geom.buffer(dist, join_style=1).exterior
    best_pt, best_score = None, 1e9
    n = max(24, int(ringg.length / 3))
    for i in range(n):
        p = ringg.interpolate(i / n, normalized=True)
        if not free(p):
            continue
        score = ROADS_U.distance(p) + (p.distance(Point(prefer)) * 0.5 if prefer else 0)
        if score < best_score:
            best_pt, best_score = p, score
    return best_pt

def mk(id_, name, kind, blurb, geom=None, pt=None, radius=None, label_h=None, short=None, stand=None):
    if geom is None and stand is None:
        host = next((b for b in buildings if b['in'] and b['_g'].contains(Point(pt))), None)
        if host is not None:
            geom = host['_g']
            if host['n'] is None:
                host['n'] = name
    if geom is not None:
        c = geom.representative_point() if not geom.centroid.within(geom) else geom.centroid
        cx, cz = c.x, c.y
    else:
        cx, cz = pt
    sp = None
    if stand is not None:
        sp = Point(stand)
    elif geom is not None:
        for dist in (14, 10, 7, 5):
            sp = stand_point(geom, dist=dist)
            if sp is not None:
                break
    else:
        # stand 10-16 m from the spot, on the side nearest a road, facing it
        best, bs = None, 1e9
        for rr in (11, 14, 17, 8):
            for k in range(32):
                q = Point(cx + rr * math.cos(k * math.pi / 16), cz + rr * math.sin(k * math.pi / 16))
                if not free(q, 1.5):
                    continue
                sc_ = ROADS_U.distance(q) + abs(rr - 12) * 0.3
                if sc_ < bs:
                    best, bs = q, sc_
            if best is not None:
                break
        sp = best
    assert sp is not None, name
    yaw = math.atan2(-(cx - sp.x), -(cz - sp.y))  # face the landmark
    lm = {'id': id_, 'n': name, 'k': kind, 'd': blurb, 'x': round(cx, 1), 'z': round(cz, 1),
          'tp': [round(sp.x, 1), round(sp.y, 1), round(yaw, 3)],
          'r': radius or (20 if geom is None else 18)}
    if short:
        lm['s'] = short
    if geom is not None:
        lm['g'] = ring(geom.simplify(1.0))
    if label_h is not None:
        lm['lh'] = label_h
    return lm

L = []
b_ = bld
L.append(mk('gate', 'Main Gate', 'gate', "DTU's main entrance on Main Bawana Road. Welcome to the 164-acre Bawana Road campus!",
            pt=(GATE['x'] + inward[0] * 3, GATE['z'] + inward[1] * 3), radius=32, label_h=9,
            stand=(GATE['x'] + inward[0] * 30, GATE['z'] + inward[1] * 30)))
fountain_loop = None
for e in ways.values():
    if e['id'] == 300016774:
        fountain_loop = poly_of(e)
L.append(mk('fountain', 'Fountain', 'spot', 'The fountain roundabout on the main road in from the gate.',
            pt=(fountain_loop.centroid.x, fountain_loop.centroid.y) if fountain_loop else naksha['Fountain'], radius=16, label_h=5))
L.append(mk('admin', 'Admin Block', 'academic', "The Administrative Block, where the university's offices sit.", b_('Admin Block')['_g']))
aud = None
for b in buildings:
    if b['in'] and b['_g'].buffer(3).contains(Point(osm_nodes['Dr BR Ambedkar Auditorium'])) and b['n'] is None:
        aud = b
if aud:
    aud['n'] = 'Dr B.R. Ambedkar Auditorium'
    aud['s'] = 'white'
    aud['lv'] = 3
    aud['h'] = 11.1
    L.append(mk('audi', 'Dr B.R. Ambedkar Auditorium', 'academic', "DTU's main auditorium, used for talks, ceremonies and events.",
                aud['_g'], short='Auditorium'))
else:
    L.append(mk('audi', 'Dr B.R. Ambedkar Auditorium', 'academic', "DTU's main auditorium, used for talks, ceremonies and events.",
                pt=osm_nodes['Dr BR Ambedkar Auditorium'], short='Auditorium'))
L.append(mk('library', 'Central Library', 'academic', "DTU's central library. Peak footfall: the week before end-sems.", b_('Central Library')['_g']))

oat_seat = poly_of(ways[792076707])
oat_stage = poly_of(ways[965246600])
# stepped seating: split the OSM amphitheatre area into tiers by distance from the stage
sc = oat_stage.centroid
dists = [sc.distance(Point(p)) for p in oat_seat.exterior.coords]
r0, r1 = min(dists), max(dists)
tiers = []
NT = 5
for k in range(NT):
    a = r0 + (r1 - r0) * k / NT - (0.5 if k == 0 else 0)
    b2 = r0 + (r1 - r0) * (k + 1) / NT + (0.5 if k == NT - 1 else 0)
    band = sc.buffer(b2, 64).difference(sc.buffer(a, 64)).intersection(oat_seat).difference(oat_stage)
    geoms = [band] if band.geom_type == 'Polygon' else [g for g in getattr(band, 'geoms', []) if g.geom_type == 'Polygon']
    for g in geoms:
        if g.area > 2:
            tiers.append({'p': ring(g.simplify(0.15)), 'h': round(0.45 * (k + 1), 2)})
OAT = {'stage': ring(oat_stage), 'stageH': 0.8, 'tiers': tiers}
print('OAT tiers', len(tiers), 'radii %.1f-%.1f' % (r0, r1))
L.append(mk('oat', 'OAT (Open Air Theatre)', 'spot', 'The open-air amphitheatre at the heart of campus, a stage for cultural events and fests.',
            oat_seat.union(oat_stage).convex_hull, radius=20, label_h=7, short='OAT'))
L.append(mk('minioat', 'Mini OAT', 'spot', "DTU's second, smaller open-air theatre, near the Admin Block.", pt=naksha['Mini OAT'], radius=18, label_h=4))
L.append(mk('tnp', 'Training & Placement Cell', 'academic', 'Where placement season gets real.', b_('Training and Placement Cell')['_g'], short='T&P Cell'))
L.append(mk('science', 'Science Block', 'academic', 'Home to the Physics and Chemistry departments and their labs.', b_('Science Block')['_g']))
L.append(mk('mech', 'Mechanical Engineering', 'academic', 'The Department of Mechanical Engineering.', b_('Department of Mechanical Engineering')['_g'], short='Mech Dept'))
if acad_complex is not None:
    L.append(mk('acad', 'Academic Complex', 'academic', 'Engineering departments wrapped around the south side of the OAT.', acad_complex))
L.append(mk('ab3', 'Academic Block 3', 'academic', 'One of the two new 8-storey academic blocks. Take the lift up for the view!', b_('Academic Block -3')['_g'], short='AB-3'))
L.append(mk('ab4', 'Academic Block 4', 'academic', 'One of the two new 8-storey academic blocks. Take the lift up for the view!', b_('Academic Block - 4')['_g'], short='AB-4'))
L.append(mk('design', 'Department of Design', 'academic', 'The Department of Design (DoD).', b_('Department of Design (DOD)')['_g'], short='Design Dept'))
L.append(mk('rajsoin', 'Raj Soin Hall', 'academic', 'A conference hall for seminars, talks and events.', b_('Raj Soin Hall')['_g']))
L.append(mk('sps', 'SPS 9-12', 'academic', 'The SPS classroom blocks: lectures, labs and last-bench naps.', b_('SPS 9-12')['_g']))
L.append(mk('pragya', 'Pragya Bhawan', 'academic', 'Pragya Bhawan, on the east side of campus.', b_('Pragya Bhawan')['_g']))
L.append(mk('lake', 'DTU Lake', 'spot', "The campus lake, the calmest corner of DTU.", water_polys[0] if len(water_polys) == 1 else
            max([w for w in water_polys if BOUND.intersects(w)], key=lambda w: w.area), radius=18, label_h=4))
L.append(mk('sports', 'Sports Complex', 'sport', 'Running track, football ground, and tennis and basketball courts.',
            track_poly if track_poly is not None else area_named('Sports Complex'), radius=18, label_h=6))
L.append(mk('gym', 'Gymnasium', 'sport', "The DTU Gymnasium, next to the sports complex.", b_('DTU Gymnasium')['_g']))
L.append(mk('badminton', 'Indoor Badminton Court', 'sport', 'The indoor badminton hall.', b_('Indoor Badminton Court')['_g'], short='Badminton Hall'))
# Wind tunnel: two independent student maps agree on this spot (OSM's tag sits on a kiosk elsewhere)
wt_pt = naksha['Wind Tunnel Lab']
wt_b = min((b for b in buildings if b['in']), key=lambda b: b['_g'].distance(Point(wt_pt)))
if wt_b['_g'].distance(Point(wt_pt)) < 12 and wt_b['n'] is None:
    wt_b['n'] = 'Wind Tunnel Lab'
    L.append(mk('wind', 'Wind Tunnel Lab', 'academic', 'The aerodynamics lab with its wind tunnel.', wt_b['_g']))
else:
    L.append(mk('wind', 'Wind Tunnel Lab', 'academic', 'The aerodynamics lab with its wind tunnel.', pt=wt_pt))
L.append(mk('micmac', 'Mic Mac', 'food', 'A favourite campus food joint.', pt=naksha['Mic Mac'], label_h=4))
L.append(mk('nescafe', 'Nescafe', 'food', 'Coffee breaks between classes.', pt=osm_nodes['Nescafe'], label_h=4))
L.append(mk('canteen', 'DTU Canteen', 'food', 'The campus food court.', b_('DTU Canteen')['_g']))
hostels = [
    ('abh', 'Aryabhatta Hostel (ABH)', 'ABH', ['ABH Block 1', 'ABH Block 2', 'ABH Block 3', 'ABH Block 4'], "Boys' hostel blocks near the main gate."),
    ('bch', 'Bhaskaracharya Hostel (BCH)', 'BCH', ['BCH Hostel'], "Boys' hostel on the west side of campus."),
    ('cvr', 'Sir C.V. Raman Hostel (CVR)', 'CVR', ['CVR Hostel'], "Boys' hostel near the sports complex."),
    ('jcb', 'Sir J.C. Bose Hostel (JCB)', 'JCB', ['JCB Hostel'], "Boys' hostel near the sports complex."),
    ('vmh', 'Varahmihir Hostel (VMH)', 'VMH', ['VMH Hostel'], "Boys' hostel on the west side of campus."),
    ('vvs', 'Sir Visvesvaraya Hostel (VVS)', 'VVS', ['VVS Hostel'], "Boys' hostel on the west side of campus."),
    ('hjb', 'Homi Jehangir Bhabha Hostel (HJB)', 'HJB', ['HJB Hostel'], "Boys' hostel on the west side of campus."),
    ('snh', 'Sister Nivedita Hostel (SNH)', 'SNH', ['Sister Nivedita Hostel'], "Girls' hostel on the south-east side of campus."),
    ('vlb', 'Virangana Lakshmibai Hostel (VLB)', 'VLB', ['VLB Hostel'], "Girls' hostel, a 12-storey tower opened in July 2022."),
    ('apj', 'Dr APJ Abdul Kalam Hostel (APJ)', 'APJ', ['APJ Hostel'], "Boys' hostel by the lake, opened in July 2022."),
]
for hid, nm, short, parts, blurb in hostels:
    g = unary_union([b_(p)['_g'] for p in parts])
    hull = g if isinstance(g, Polygon) else g.convex_hull
    for p in parts:
        b_(p)['n'] = nm if len(parts) == 1 else p.replace('ABH', 'Aryabhatta')
    L.append(mk(hid, nm, 'hostel', blurb, hull, short=short))
hc = b_('DTU HealthCare Facility')
hc['n'] = 'Health Centre'
L.append(mk('health', 'Health Centre', 'spot', 'The campus health centre.', hc['_g']))
L.append(mk('dsm', 'Delhi School of Management', 'academic', "DTU's management school.", pt=osm_nodes['Delhi School of Management'], short='DSM'))
print('landmarks', len(L))
# rooftops you can visit (the new 8-storey academic blocks)
for lm in L:
    if lm['id'] in ('ab3', 'ab4'):
        nm = 'Academic Block -3' if lm['id'] == 'ab3' else 'Academic Block - 4'
        idx = next(i for i, b in enumerate(buildings) if b['n'] == nm)
        g = buildings[idx]['_g']
        rp = g.buffer(-3).representative_point()
        lm['roof'] = {'i': idx, 'x': round(rp.x, 1), 'z': round(rp.y, 1), 'h': buildings[idx]['h']}
assert free(Point(SPAWN['x'], SPAWN['z'])), 'spawn blocked'
for lm in L:
    assert BOUND.contains(Point(lm['tp'][0], lm['tp'][1])), lm['n']
FOUNTAIN_R = 4.6

# plain map/scene labels (not "discoveries")
LABELS = []
def lab(n, pt, k='minor'):
    LABELS.append({'n': n, 'x': round(pt[0], 1), 'z': round(pt[1], 1), 'k': k})
for nm in ('Udupi Cafeteria', 'Dazzledine', 'Bistro 57', "Domino's", 'NIght Canteen (Amul)', 'Deltech Cafe', 'State Bank of India', 'DCE Post Office'):
    if nm in osm_nodes and BOUND.contains(Point(osm_nodes[nm])):
        lab(nm.replace('NIght', 'Night'), osm_nodes[nm], 'food' if nm not in ('State Bank of India', 'DCE Post Office') else 'minor')
for nm, key in (('SPS 13', 'SPS 13'), ('SPS 14', 'SPS 14')):
    g = b_(key)['_g']; lab(nm, (g.centroid.x, g.centroid.y))
for nm, show in (('Computer Eng', 'Computer Engg'), ('Electrical Eng', 'Electrical Engg'), ('Civil Eng', 'Civil Engg'),
                 ('Information Technology', 'IT Dept'), ('BioTechnology', 'Biotechnology'), ('Applied Chemical Dept', 'Applied Chemistry'),
                 ('Applied Physics Dept', 'Applied Physics'), ('Applied Maths Dept', 'Applied Maths'), ('ATM', 'ATM'), ('Parking', 'Parking')):
    if nm in naksha and BOUND.contains(Point(naksha[nm])):
        lab(show, naksha[nm])
for nm in ('SPS 1-4', 'SPS 5-8', 'HPMC Juice', 'Amul', 'Concert Ground', 'Workshop'):
    if nm in naksha and BOUND.contains(Point(naksha[nm])):
        lab(nm, naksha[nm], 'food' if nm in ('HPMC Juice', 'Amul') else 'minor')
g = b_('DTU Guest House')['_g']; lab('Guest House', (g.centroid.x, g.centroid.y))
lab('Bawana Road', (GATE['x'] - inward[0] * 22, GATE['z'] - inward[1] * 22), 'road')


# ---------------------------------------------------------------- game layer: road graph, challenges, collectibles
import heapq
adj = {}
def nkey(p): return (round(p[0], 1), round(p[1], 1))
for r in roads:
    if not r['in']:
        continue
    pts = [nkey(p) for p in r['p']]
    for a, b2 in zip(pts, pts[1:]):
        if a == b2: continue
        w = math.hypot(a[0] - b2[0], a[1] - b2[1])
        adj.setdefault(a, []).append((b2, w)); adj.setdefault(b2, []).append((a, w))
# keep the largest connected component
seen, comps = set(), []
for n0 in adj:
    if n0 in seen: continue
    comp, st = [], [n0]; seen.add(n0)
    while st:
        u = st.pop(); comp.append(u)
        for v, _ in adj[u]:
            if v not in seen: seen.add(v); st.append(v)
    comps.append(comp)
main_comp = set(max(comps, key=len))
print('road graph nodes', len(adj), 'main component', len(main_comp))
gnodes = list(main_comp)
def nearest(p): return min(gnodes, key=lambda n: (n[0] - p[0]) ** 2 + (n[1] - p[1]) ** 2)
def route(a, b2):
    s0, t0 = nearest(a), nearest(b2)
    dist, prev, pq = {s0: 0}, {}, [(0, s0)]
    while pq:
        d0, u = heapq.heappop(pq)
        if u == t0: break
        if d0 > dist[u]: continue
        for v, w in adj[u]:
            nd = d0 + w
            if nd < dist.get(v, 1e18): dist[v] = nd; prev[v] = u; heapq.heappush(pq, (nd, v))
    path = [t0]
    while path[-1] != s0: path.append(prev[path[-1]])
    path.reverse()
    pts = [tuple(a)] + path + [tuple(b2)]
    return pts
def plen(pts): return sum(math.hypot(x2 - x1, z2 - z1) for (x1, z1), (x2, z2) in zip(pts, pts[1:]))
LMX = {l['id']: l for l in L}
def tp(i): return (LMX[i]['tp'][0], LMX[i]['tp'][1])
CH = [
    ('late', 'Late for class!', "9 AM lecture at SPS 9-12 and you're still at the Main Gate. Move!", ['gate', 'sps']),
    ('maggi', 'Mic Mac delivery', 'Your roommate at VVS wants Mic Mac food while it is still hot.', ['micmac', 'vvs']),
    ('book', 'Library due date', 'The book is due today. Get from Academic Block 4 to the Central Library.', ['ab4', 'library']),
    ('placement', 'Placement day', 'Your interview slot at the T&P Cell starts in minutes. Run from HJB!', ['hjb', 'tnp']),
    ('shift', 'Hostel shift', 'Carry your luggage from CVR all the way to Aryabhatta. Cycle recommended.', ['cvr', 'abh']),
    ('darshan', 'Campus darshan', 'Show a fresher around: Gate, Fountain, Admin Block, OAT, Library, Sports Complex.', ['gate', 'fountain', 'admin', 'oat', 'library', 'sports']),
]
challenges = []
for cid, nm, blurb, stops in CH:
    full, cps = [], []
    for a, b2 in zip(stops, stops[1:]):
        seg = route(tp(a), tp(b2))
        full += seg if not full else seg[1:]
        cps.append([round(tp(b2)[0], 1), round(tp(b2)[1], 1)])
    ln = plen(full)
    challenges.append({'id': cid, 'n': nm, 'd': blurb, 'start': [round(tp(stops[0])[0], 1), round(tp(stops[0])[1], 1)], 'cps': cps,
                       'route': [[round(x, 1), round(z, 1)] for x, z in LineString(full).simplify(0.8).coords],
                       'len': round(ln), 'medals': [round(ln / 9.3 + 2), round(ln / 6.3 + 3), round(ln / 3.6 + 6)]})
# running-track lap
if track_poly is not None:
    mid = track_poly.buffer(-3.75).exterior
    pts = [mid.interpolate(k / 48, normalized=True) for k in range(49)]
    lap = [[round(q.x, 1), round(q.y, 1)] for q in pts]
    ln = mid.length
    challenges.append({'id': 'lap', 'n': 'Track lap', 'd': 'One full lap of the running track at the Sports Complex.', 'start': lap[0],
                       'cps': [lap[12], lap[24], lap[36], lap[48]], 'route': lap, 'len': round(ln),
                       'medals': [round(ln / 9.3 + 2), round(ln / 6.3 + 3), round(ln / 3.6 + 6)]})
for c in challenges:
    for q in [c['start']] + c['cps']:
        assert free(Point(q), 0.5) or c['id'] == 'lap', (c['id'], q)
    print('challenge', c['id'], c['len'], 'm', c['medals'])
# collectibles: spread along campus roads (farthest-point sampling) + a few special spots
cand = []
for ln_ in road_lines:
    k = 0.0
    while k < ln_.length:
        q = ln_.interpolate(k); k += 12
        if free(q, 1.0): cand.append((round(q.x, 1), round(q.y, 1)))
picked = [min(cand, key=lambda q: (q[0] - SPAWN['x']) ** 2 + (q[1] - SPAWN['z'] + 40) ** 2)]
dmin = [math.hypot(q[0] - picked[0][0], q[1] - picked[0][1]) for q in cand]
while len(picked) < 34:
    i = max(range(len(cand)), key=lambda j: dmin[j]); picked.append(cand[i])
    for j, q in enumerate(cand):
        dmin[j] = min(dmin[j], math.hypot(q[0] - cand[i][0], q[1] - cand[i][1]))
collect = [[x, 0, z] for x, z in picked]
stc = oat_stage.centroid
collect.append([round(stc.x, 1), 0.8, round(stc.y, 1)])
for lm in L:
    if 'roof' in lm: collect.append([lm['roof']['x'], lm['roof']['h'], lm['roof']['z'] + 4])
if track_poly is not None:
    c0 = track_poly.centroid; collect.append([round(c0.x, 1), 0, round(c0.y, 1)])
top = max(tiers, key=lambda t: t['h']); tc = Polygon(top['p']).representative_point()
collect.append([round(tc.x, 1), top['h'], round(tc.y, 1)])
lk = max([w for w in water_polys if BOUND.intersects(w)], key=lambda w: w.area)
sp_ = stand_point(lk, dist=3); collect.append([round(sp_.x, 1), 0, round(sp_.y, 1)])
GAME = {'challenges': challenges, 'collect': collect, 'oatTop': top['h']}
print('collectibles', len(collect))

# ---------------------------------------------------------------- trees (procedural, avoid everything solid)
blocked = unary_union([b['_g'].buffer(3.5) for b in buildings if b['in']] +
                      [ln.buffer(4.5) for ln in road_lines] +
                      [a.buffer(2) for a in water_polys + pitch_polys] +
                      ([track_poly.buffer(3)] if track_poly is not None else []) +
                      [oat_seat.union(oat_stage).convex_hull.buffer(6)])
inner = BOUND.buffer(-4)
from shapely.prepared import prep
pb, pin = prep(blocked), prep(inner)
trees = []
minx, minz, maxx, maxz = BOUND.bounds
step = 11.0
zz = minz
while zz < maxz:
    xx = minx
    while xx < maxx:
        if random.random() < 0.5:
            p = Point(xx + random.uniform(-4, 4), zz + random.uniform(-4, 4))
            if pin.contains(p) and not pb.contains(p):
                trees.append([round(p.x, 1), round(p.y, 1), round(random.uniform(0.75, 1.35), 2), random.randint(0, 2)])
        xx += step
    zz += step
# avenue trees along campus roads
for ln in road_lines:
    if ln.length < 30:
        continue
    n = int(ln.length // 13)
    for i in range(1, n):
        p = ln.interpolate(i * 13)
        p2 = ln.interpolate(min(ln.length, i * 13 + 1))
        dx, dz = p2.x - p.x, p2.y - p.y
        L2 = math.hypot(dx, dz) or 1
        for side in (-1, 1):
            q = Point(p.x - dz / L2 * 7.5 * side, p.y + dx / L2 * 7.5 * side)
            if pin.contains(q) and not prep(unary_union([b['_g'].buffer(3) for b in buildings if b['in']])).contains(q) \
                    and ROADS_U.distance(q) > 3.2 and not any(q.within(w.buffer(2)) for w in water_polys + pitch_polys):
                if random.random() < 0.7:
                    trees.append([round(q.x, 1), round(q.y, 1), round(random.uniform(0.8, 1.2), 2), 3])
# keep teleport viewpoints clear: no trees on the player spot or between it and the camera behind
def view_clear(t):
    for lm in L:
        sx, sz, yaw = lm['tp']
        bx, bz = math.sin(yaw), math.cos(yaw)          # camera sits behind: +(sin, cos) * dist
        rx, rz = t[0] - sx, t[1] - sz
        along = rx * bx + rz * bz
        perp = abs(rx * bz - rz * bx)
        if -3 < along < 16 and perp < 4.5:
            return False
    return True
trees = [t for t in trees if view_clear(t)]
keep_clear = [c['start'] for c in challenges] + [q for c in challenges for q in c['cps']] + [[c[0], c[2]] for c in collect]
trees = [t for t in trees if all(math.hypot(t[0] - q[0], t[1] - q[1]) > 5 for q in keep_clear)]
print('trees', len(trees))

# ---------------------------------------------------------------- output
for b in buildings:
    b.pop('_g', None)
out = {
    'v': 1,
    'origin': ORIGIN,
    'bounds': [round(v, 1) for v in AOI.bounds],
    'boundary': ring(BOUND),
    'gate': GATE,
    'spawn': SPAWN,
    'oat': OAT,
    'fountainR': FOUNTAIN_R,
    'game': GAME,
    'buildings': buildings,
    'roads': roads,
    'areas': areas,
    'trees': trees,
    'landmarks': L,
    'labels': LABELS,
    'credits': 'Map data © OpenStreetMap contributors (ODbL) · Overture Maps Foundation · DTU-Naksha & DTU-Maps student POIs',
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(out, open(OUT, 'w'), separators=(',', ':'))
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
