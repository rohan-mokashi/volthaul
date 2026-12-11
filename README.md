# Volthaul

A map tool for choosing where to build charging hubs for battery-electric heavy trucks.

## Run it

Needs Node.js (any recent version) and an internet connection for the map libraries.

```
node tools/serve.mjs
```

Then open http://localhost:5173. Running it this way turns on **live mode**: a detailed street basemap, and a **Scan this view** button (Data tab) that pulls truck stops, chargers, substations and motorways for any region in the world from OpenStreetMap. Range chain then routes along the scanned highways too. If the main OpenStreetMap server is busy, the scan tries a public mirror.

Opened as a Claude artifact, it runs in **embedded mode**: the same app with an offline basemap and the bundled India data, but no live scanning.

## What it does

- **Score mix**: every hexagon touching a highway or truck stop gets a 0 to 100 siting score from up to five factors: dwell demand, corridor load, grid reach, service gap and truck traffic. Drag the weights or pick a preset. The map updates as you drag.
- **Inspect**: click a hexagon to see its score, rank, each factor's share, what's inside it, and its distance to the nearest substation and charger.
- **Lasso** (key 2): draw round an area to get totals and its best five sites.
- **Measure** (key 3): straight-line distance.
- **Range chain** (key 4): click towns along a route. Volthaul follows the highway network between your clicks (computed in the browser, no routing server), then places charging stops at the best site before each battery runs low and flags gaps where no good site exists. Untick "Follow highways" for straight lines.
- **Charger lists**: load a CSV of stations from a charging network or partner (Data tab) so the service-gap score counts them.
- **Shortlist**: pin sites, add notes, export as CSV or GeoJSON. Saved in your browser.
- **Your own data**: drop a CSV of GPS stop events (lat, lng, optional dwell minutes and truck count). Demand can come from open data, your file, or a blend. The file never leaves your browser. **Try a made-up sample** loads invented stops round real truck stops so people can see the feature without a file.
- **Truck traffic counts**: load a CSV of trucks per day at points on the road (Data tab). Columns are found by name (lat, lng, and a count column such as `trucks_per_day`, `hgv_aadt` or `aadt`; an optional name). Each hexagon takes a distance-weighted average of counts within 30 km; hexagons with no count nearby leave the factor out and the other weights share the score. **Try made-up counts** places invented counts on highways in view. No counts are bundled: the India toll plaza figures we checked are not published under an open licence.
- **Site report**: from Inspect or the Shortlist, open a one-page report for a site: map snapshot, what drives each factor, nearby substations, chargers, truck stops and counts, a checklist and your notes. Print it or save it as a PDF from the browser. Inside the private Claude preview printing may be blocked, so the report links to the same site on the public copy.
- **Phones**: the panel becomes a bottom sheet. Tap the bar on top to lower it; picking a map tool lowers it for you.
- **Shareable scenarios**: the page address carries the view, weights, filter, hexagon size and selected site, for example `#at-2147-7904-z80&mix=6-5-5-4-5&top=30&hex=5&site=8560960bfffffff`. **Copy link** (Mix tab, Inspect, report) copies it. Add `&report` to open the site report straight away. Files people load themselves are never in the link. Inside the private Claude preview, copied links point at the public copy, https://volthaul.vercel.app.

## Updating the public site

The public copy is at https://volthaul.vercel.app. After changing anything, run this from this folder (on Windows PowerShell, use `npx.cmd`):

```
npx vercel deploy --prod
```

`.vercelignore` keeps `tools/` and this README off the public site. The Vercel Hobby plan is for non-commercial use; move to a paid plan before charging anyone.

## Refreshing the bundled India data

1. Download Natural Earth GeoJSON files (`ne_50m_admin_0_countries`, `ne_50m_admin_1_states_provinces_lines`, `ne_10m_populated_places_simple`) from https://github.com/nvkelso/natural-earth-vector/tree/master/geojson into one folder.
2. Into the same folder, save four Overpass CSV exports for India named `fuel.csv`, `rest.csv`, `charge.csv` and `sub.csv` (the queries are in the build script's header comments and in `scan()` in index.html). The main Overpass server is often busy; the mirror at maps.mail.ru worked when this was built.
3. For the highway network, put Overpass tiles in a `roads` subfolder named `t_<lat>_<lng>.json` (4 by 4 degree boxes; the query format is in the build script).
4. Run `node tools/build-data.mjs <that folder>`.
5. Then pre-count highway km per hexagon, which keeps phones fast: `cd tools`, `npm install` (once), `node bin-roads.mjs`.

## Files

- `index.html`: the whole app
- `data/places.js`: world cities for search and labels (always loaded)
- `data/india.js`: India truck stops, chargers and substations (always loaded)
- `data/roads-india.js`: India highway network with pre-counted hexagon totals (loaded just after the map appears)
- `data/base.js`: offline basemap (loaded only when the live basemap is unreachable)
- `vercel.json`: lets browsers cache the data files on the public site
- `tools/build-data.mjs`: rebuilds the data
- `tools/bin-roads.mjs`: adds the pre-counted hexagon totals
- `tools/serve.mjs`: local server
- `THIRD-PARTY-NOTICES.md`: licences for libraries and data

## Licence

- **Code** (`index.html`, `tools/`): Apache License 2.0, see `LICENSE`. Copyright 2026 Rohan Mokashi.
- **`data/india.js` and `data/roads-india.js`**: built from OpenStreetMap, © OpenStreetMap contributors, under the Open Database Licence 1.0 (https://www.openstreetmap.org/copyright). An adapted version of these databases that you share must also be under ODbL.
- **`data/base.js` and `data/places.js`**: from Natural Earth, public domain.
- Libraries the page loads keep their own licences; see `THIRD-PARTY-NOTICES.md`.
