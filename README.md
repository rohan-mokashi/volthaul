# Volthaul

[![Check](https://github.com/rohan-mokashi/volthaul/actions/workflows/check.yml/badge.svg)](https://github.com/rohan-mokashi/volthaul/actions/workflows/check.yml)

**Where should electric trucks charge?** Volthaul is a map tool for choosing sites for battery-electric heavy-truck charging hubs. It scores every highway hexagon across India, Europe, North America, and Australia and New Zealand from open data. You tune the weights, plan routes, and print a one-page report for any site.

**Try it: https://volthaul.vercel.app**

![Volthaul showing central India, with a high-scoring site near Jhansi selected and its score breakdown in the side panel](docs/screenshot.png)

![The map recolouring as the weight presets change, then a site being inspected](docs/demo.gif)

| Site report | On a phone |
|---|---|
| <img src="docs/report.png" alt="One-page site report with a map, factor table, nearby substations and a checklist" width="480"> | <img src="docs/phone.png" alt="Volthaul on a phone, with the controls in a bottom sheet" width="240"> |

## What it does

- **Score mix**: every hexagon touching a highway or truck stop gets a 0 to 100 siting score from up to five factors: dwell demand, corridor load, grid reach, service gap and truck traffic. Drag the weights or pick a preset. The map updates as you drag.
- **Regions**: India loads with the page. Europe, North America (the US, Canada and Mexico) and Australia with New Zealand load the first time you move the map there, or click their names in the Data tab. Scores are ranked within each region, so Europe's dense motorway network doesn't push India's sites down the list. Outside India, chargers are only those tagged for trucks, substations are the transmission grid (33 kV and up), and points more than about 15 km from a highway are left out, which keeps the downloads to 3.8 MB for Europe, 2.8 MB for North America and 0.4 MB for Australia and New Zealand.
- **Best in this view**: the Mix tab lists the five highest-scoring hexagons in the part of the map you can see. It updates as you move the map or change weights; pick one to inspect it.
- **Compare two mixes**: in the Mix tab, pick a second set of weights (a preset, or your own). The map then shows which hexagons make your Top-% cut under both mixes and which only under one, and the list shows the sites in view that hold up best, ordered by the worse of their two ranks. Inspect, the site report, the shortlist table, exports and shared links (`&vs=4-3-10-3-3`) carry the second mix too. Lasso and Range chain keep using the first.
- **Inspect**: click a hexagon to see its score, rank in its region, each factor's share, what's inside it, and its distance to the nearest substation and charger.
- **Lasso** (key 2): draw round an area to get totals and its best five sites.
- **Measure** (key 3): straight-line distance.
- **Range chain** (key 4): click towns along a route. Volthaul follows the highway network between your clicks (computed in the browser, no routing server), then places charging stops at the best site before each battery runs low and flags gaps where no good site exists. Untick "Follow highways" for straight lines.
- **Site report**: from Inspect or the Shortlist, open a one-page report for a site: map snapshot, what drives each factor, nearby substations, chargers, truck stops and counts, a checklist and your notes. Print it or save it as a PDF from the browser.
- **Shareable scenarios**: the page address carries the view, weights, filter, hexagon size and selected site, for example `#at-2147-7904-z80&mix=6-5-5-4-5&top=30&hex=5&site=8560960bfffffff`. **Copy link** (Mix tab, Inspect, report) copies it. Add `&report` to open the site report straight away. Files people load themselves are never in the link.
- **Shortlist**: pin sites, add notes, compare them side by side (score, each factor, nearest substation and charger, trucks per day, parking), download it as a spreadsheet (CSV), a KML file for Google Earth or QGIS (a pin and hexagon outline per site, your note and a link back), or GeoJSON for GIS tools. Every format carries the score, factors, nearest substation and charger, and the link. Saved in your browser.
- **Your own data** (Data tab; files never leave your browser):
  - GPS stop events (lat, lng, optional dwell minutes and truck count). Demand can come from open data, your file, or a blend.
  - Truck traffic counts (lat, lng and a count column such as `trucks_per_day`, `hgv_aadt` or `aadt`). Each hexagon takes a distance-weighted average of counts within 30 km; hexagons with no count nearby leave the factor out. No counts are bundled for India: the toll plaza figures we checked are not published under an open licence. Germany, Great Britain, the United States, Queensland, New South Wales, Victoria and New Zealand already come with open truck counts (BASt, CC BY 4.0; Department for Transport, Open Government Licence v3.0; FHWA HPMS, public domain; Queensland TMR, Victoria DTP and NZ Transport Agency, CC BY 4.0; Transport for NSW, Creative Commons Attribution); yours are used alongside them. Inspect shows the year of the counts behind a hexagon where the source gives one.
  - Charger lists from a charging network or partner, so the service-gap score counts them.
  - Each has a **made-up sample** button, so people can see the feature without a file.
- **Anywhere else**: in the full version, **Scan this view** (Data tab) pulls truck stops, chargers, substations and motorways for any region from OpenStreetMap.
- **Keyboard**: Tab to the map, pan with the arrow keys, zoom with + and -, and press Enter to inspect the hexagon under the crosshair (or the nearest scored one). The result is read out by screen readers. In the panel, the arrow keys move between tabs; keys 1 to 4 pick a map tool.
- **Offline**: after one visit, the app and every region you have opened reload with no signal (a service worker, `sw.js`, keeps them). Online it always fetches the latest version first. On a phone you can add it to the home screen.
- **Phones**: the panel becomes a bottom sheet. Tap the bar on top to lower it; picking a map tool lowers it for you.

## How well does it work?

We checked the scores against places in Europe where truck chargers already exist: 199 District hexagons, each compared with the other scored hexagons in its own country, using the Balanced weights and the December 2026 data.

| | Volthaul | Pure chance |
|---|---|---|
| Hexagons a charger site outscores, on average | 82% | 50% |
| Charger sites in the top 30% | 79% | 30% |
| Charger sites in the top 15% | 58% | 15% |
| Charger sites in the top 3% | 21% | 3% |

- **Use it to narrow down, not to pick a winner.** About one real charger site in five falls outside the top 30%.
- **Use the Town hexagon size for final picks.** There the score beats simply counting fuel stations by about 4.5 points. At District size the two are too close to call.
- All four presets come within a point of each other on this test. About half the sites are in Germany; the other countries do just as well.

What it doesn't show: that those sites make money, or how well the scores work in India, which has too few truck chargers on the map to test. It covers only chargers near highways that OpenStreetMap volunteers have tagged for trucks. Service gap is left out, because it marks a place down for already having a charger, so that factor is untested.

To repeat it: `node tools/backtest.mjs ne_50m_admin_0_countries.geojson` (add `6` for Town size), with the countries file from [Refreshing the bundled data](#refreshing-the-bundled-data).

## Run it locally

Needs Node.js (any recent version) and an internet connection for the map libraries.

```
node tools/serve.mjs
```

Then open http://localhost:5173. Opened as a Claude artifact, the same app runs with an offline basemap and no live scanning.

## Checks

Every push runs [`tools/smoke.mjs`](tools/smoke.mjs) on GitHub Actions: it opens the app in headless Chrome and checks that India loads and scores, a shared link restores its scenario and opens the site report, made-up traffic counts load, comparing two mixes sorts every hexagon correctly, and there are no script errors. The three parts can run side by side with `--part=basics`, `--part=regions` and `--part=offline`. To run it yourself: `cd tools`, `npm install` (once), then `node smoke.mjs` from the project folder, or `node tools/smoke.mjs https://volthaul.vercel.app/` to test the live site.

## Updating the public site

The public copy is at https://volthaul.vercel.app. Once the Vercel project is connected to this repository, every push to `main` deploys it. Without that connection, deploy by hand from this folder (on Windows PowerShell, use `npx.cmd`):

```
npx vercel deploy --prod
```

`.vercelignore` keeps `tools/`, `docs/` and this README off the public site. The Vercel Hobby plan is for non-commercial use; move to a paid plan before charging anyone.

## Refreshing the bundled data

All of these use OpenStreetMap through the Overpass API. The main server is often busy; the mirror at maps.mail.ru worked when this was built.

**India**
1. Download Natural Earth GeoJSON files (`ne_50m_admin_0_countries`, `ne_50m_admin_1_states_provinces_lines`, `ne_10m_populated_places_simple`) from https://github.com/nvkelso/natural-earth-vector/tree/master/geojson into one folder.
2. Into the same folder, save four Overpass CSV exports for India named `fuel.csv`, `rest.csv`, `charge.csv` and `sub.csv` (the queries are in the header of `tools/build-data.mjs`).
3. For the highway network, put Overpass tiles in a `roads` subfolder named `t_<lat>_<lng>.json` (4 by 4 degree boxes; the query is in `tools/build-region.mjs`).
4. `cd tools`, `npm install` (once), then from the project folder `node tools/build-data.mjs <that folder>`.

**Europe, North America, Australia and New Zealand**
1. `node tools/fetch-region.mjs <raw folder> <path to ne_50m_admin_0_countries.geojson> europe` downloads the Overpass tiles that touch the region into `<raw folder>/europe` (`roads/` 4 by 4 degrees, `pois/` 8 by 8 degrees; the queries are in the header of `tools/build-region.mjs`). It retries busy servers and skips tiles it already has.
2. `node tools/fetch-counts.mjs <raw folder>` saves the open truck counts, one file per source (Germany and Great Britain into `europe/`, the United States into `na/`, Queensland, Victoria and New Zealand into `oceania/`).
3. `node tools/build-region.mjs <raw folder>/europe europe <path to ne_50m_admin_0_countries.geojson>`. Region ids and boxes are in `tools/regions.mjs`.

Both builders keep every junction so the app can route on the network, bridge short gaps where a highway briefly becomes an ordinary road, and pre-count highway km per hexagon so phones stay fast (`tools/roads-lib.mjs`).

**README pictures and link preview**: `node tools/shots.mjs` remakes `docs/*` and `og.png`.

## Files

- `index.html`: the whole app
- `data/places.js`: world cities for search and labels (always loaded)
- `data/india.js`: India truck stops, chargers and substations (always loaded)
- `data/roads-india-bins.js`: India's highway km per hexagon (16 KB), so scores show as soon as the map does
- `data/bins-<id>-4.json`, `data/bins-<id>-6.json`: the same counts for the Regional and Town sizes, one small file per region, fetched when someone picks that size (made by `tools/pack-roads.mjs`)
- `data/roads-india.bin`: India's highway network, packed by `tools/pack-roads.mjs` (650 KB); it draws the highways and plans routes
- `data/roads-india.js`: the same network as JSON, used only by browsers that cannot unpack the `.bin` file
- `data/region-europe.js`, `data/region-na.js`, `data/region-oceania.js`: points and highway networks for Europe, North America, and Australia and New Zealand (loaded when the map moves there). The app downloads each as `region-<id>-lite.js` plus packed highways in `region-<id>-roads.bin` (about a quarter smaller, made by `tools/pack-roads.mjs`); the full file is the fallback
- `data/base.js`: offline basemap (loaded only when the live basemap is unreachable)
- `og.png`: the picture shown when a link to the site is shared
- `vercel.json`: lets browsers cache the data files on the public site
- `tools/`: data builders, local server, smoke test, score check (`backtest.mjs`) and screenshot script
- `THIRD-PARTY-NOTICES.md`: licences for libraries and data

## Licence

- **Code** (`index.html`, `tools/`): Apache License 2.0, see `LICENSE`. Copyright 2026 Rohan Mokashi.
- **`data/india.js`, `data/roads-india.js`, `data/roads-india.bin`, `data/roads-india-bins.js`, `data/region-europe.js`, `data/region-na.js` and `data/region-oceania.js`, with their `-lite.js` and `-roads.bin` versions, and `data/bins-*.json`**: built from OpenStreetMap, © OpenStreetMap contributors, under the Open Database Licence 1.0 (https://www.openstreetmap.org/copyright). An adapted version of these databases that you share must also be under ODbL.
- **`data/base.js` and `data/places.js`**: from Natural Earth, public domain.
- **App icon** (`icon.svg` and the PNG icons): drawn for Volthaul, Apache License 2.0 like the code.
- **Pictures** (`docs/`, `og.png`): screenshots of the app; the map data in them is © OpenStreetMap contributors, with basemap tiles from OpenFreeMap.
- Libraries the page loads keep their own licences; see `THIRD-PARTY-NOTICES.md`.
