# DTU Simulator

A walkable, 1:1 stylised Delhi Technological University (Bawana Road campus) in your browser, in the spirit of stanfordsimulator.com.
Unofficial fan project — not affiliated with Delhi Technological University.

## Deploy on Netlify

- **From this GitHub repo (recommended):** Netlify → "Add new site" → "Import an existing project" → pick this repo.
  The included `netlify.toml` tells Netlify to run `npm run build` and publish `dist/`, so every push redeploys automatically.
- **Drag and drop:** run `npm install && npm run build`, then drag the `dist/` folder onto https://app.netlify.com/drop.
- **CLI:** `npm run build && npx netlify-cli deploy --dir=dist --prod`

After deploying, optionally change `og:image` / `twitter:image` in `index.html` from `/og.jpg` to your full URL
(e.g. `https://your-site.netlify.app/og.jpg`) — some apps (Facebook, LinkedIn) only show link previews with absolute image URLs.

## What's in it

- Real campus layout: building footprints, roads, the lake, sports grounds and the campus wall come from OpenStreetMap
  (plus Overture Maps footprints for buildings OSM lacks, e.g. the academic complex south of the OAT). Positions are 1:1 in metres.
- 37 places to discover (Admin Block, OAT, Mini OAT, Central Library, Auditorium, T&P Cell, Academic Blocks 3 & 4, Raj Soin Hall,
  SPS, Science Block, Mech Dept, DTU Lake, Sports Complex, Mic Mac, Nescafe, Canteen, all the named hostels…), saved progress.
- 7 timed challenges with gold/silver/bronze medals (Late for class!, Mic Mac delivery, Track lap, Campus darshan…), with a route line on the minimap.
- 40 samosas to collect, 18 tasks that earn credits, and ranks from Fresher to DTU Legend.
- Students walking the campus roads who chat when you walk up to them.
- Walk, run, cycle, jump; climb the OAT steps; take the lift to the roof of Academic Block 3 or 4.
- Minimap, full map with "Jump to a place" fast travel, day / sunset / night (lit windows + street lamps).
- Character customiser (name, skin tone, hair, kurta/hoodie/tee, colours, backpack).
- Phone friendly: left-thumb joystick, drag to look, pinch to zoom; desktop: WASD/arrows, Shift, B, Space, M, N, Esc.

## Accuracy notes

- Footprints and positions are real map data. Heights use OSM `building:levels` where tagged (Academic Blocks 3/4 = 8 floors,
  hostels = 4) and the 12-storey VLB hostel from news reports; other heights, colours, windows and trees are stylised.
- A few spots OSM doesn't name come from student-made DTU maps (DTU-Naksha, DTU-Maps): Mic Mac, Mini OAT, Main Gate, Wind Tunnel Lab.
  Where the two student maps and OSM disagreed (Wind Tunnel), the location both student maps agree on was used.
- Not modelled: building interiors, exact roof shapes, newer buildings missing from the map data.

## Rebuild from source

```
npm install                 # three.js + esbuild
npm run build               # src/ + static/ -> dist/   (all you need to deploy)
npm run data                # optional: raw/*.json -> src/campus.json (needs: pip install shapely)
```
Tests (headless Chrome + Playwright): `python3 -m http.server 8765 -d dist` then `python3 tools/test_logic.py`,
`python3 tools/test_game.py`, `python3 tools/test_desktop.py`, `python3 tools/test_mobile.py`.

## Credits & licences

- Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL) — https://www.openstreetmap.org/copyright
- Building footprints: Overture Maps Foundation (OSM-derived data under ODbL; ML footprints under CDLA-Permissive-2.0)
- Point locations for a few spots: DTU-Naksha (github.com/marwadi09/DTU-Naksha) and DTU-Maps (github.com/RavneetDTU/DTU-Maps)
- 3D engine: three.js (MIT)
