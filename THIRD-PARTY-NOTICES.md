# Third-party notices

Loaded from public CDNs at runtime (not copied into this folder):

- **MapLibre GL JS 4.7.1**: BSD-3-Clause. Copyright (c) 2023 MapLibre contributors. https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt
- **h3-js 4.1.0**: Apache License 2.0, including its patent grant. Copyright Uber Technologies, Inc. https://github.com/uber/h3-js/blob/master/LICENSE
- **Barlow and Barlow Condensed** (via Google Fonts): SIL Open Font License 1.1. Copyright The Barlow Project Authors.

Data bundled in `data/`:

- `data/india.js`, `data/roads-india.js`, `data/roads-india.bin`, `data/roads-india-bins.js`, `data/region-europe.js`, `data/region-na.js` and `data/region-oceania.js` (and their `-lite.js` and `-roads.bin` versions), and `data/bins-*.json`: © OpenStreetMap contributors, Open Database License 1.0. https://www.openstreetmap.org/copyright
- `data/base.js` and `data/places.js`: Natural Earth, public domain. https://www.naturalearthdata.com
- Truck traffic counts inside the region files (the `counts` field):
  - Germany, in `data/region-europe.js` and `data/region-europe-lite.js`: Bundesanstalt für Straßenwesen (BASt), automatic counting stations on motorways and federal roads, annual results (Jawe CSV), Creative Commons Attribution 4.0 (CC BY 4.0). https://www.bast.de/dauerzaehlstellen . Changed: only the station position and the heavy-vehicle daily average (DTV_SV, all days) are kept, from the latest year each station has data.
  - Great Britain, in `data/region-europe.js` and `data/region-europe-lite.js`: Department for Transport, road traffic statistics, annual average daily flows (dft_traffic_counts_aadf). Contains public sector information licensed under the Open Government Licence v3.0. https://roadtraffic.dft.gov.uk/downloads . Changed: all-HGV flows on major roads, the latest year for each count point, averaged per H3 hexagon of about 17 km.
  - United States, in `data/region-na.js` and `data/region-na-lite.js`: Federal Highway Administration, Highway Performance Monitoring System (HPMS), a work of the U.S. Government in the public domain. https://www.fhwa.dot.gov/policyinformation/hpms.cfm . Changed: single-unit plus combination truck AADT on Interstates and other freeways, averaged per H3 hexagon of about 17 km.
  - Queensland, in `data/region-oceania.js` and `data/region-oceania-lite.js`: Department of Transport and Main Roads, Traffic census for the Queensland state-declared road network, 2025, Creative Commons Attribution 4.0 (CC BY 4.0). https://www.data.qld.gov.au/dataset/traffic-census-for-the-queensland-state-declared-road-network . Changed: AADT multiplied by the share of heavy vehicles at each site, averaged per H3 hexagon of about 17 km.
  - New South Wales, in `data/region-oceania.js` and `data/region-oceania-lite.js`: Transport for NSW, NSW Roads Traffic Volume Counts, published on the Transport Open Data Hub under a Creative Commons Attribution licence (CC BY). https://opendata.transport.nsw.gov.au/data/dataset/nsw-roads-traffic-volume-counts-api . Changed: heavy vehicles per day over all days of full years, both directions together, from each station's latest year since 2010, with the year kept; where a record appears more than once the latest update is used; counts of zero and heavy shares over 60% of all traffic are left out. Transport for NSW notes that some of these counts have data-quality and sensor problems.
  - Victoria, in `data/region-oceania.js` and `data/region-oceania-lite.js`: Department of Transport and Planning, Annual Average Daily Traffic Volume 2019, Creative Commons Attribution 4.0 (CC BY 4.0). https://opendata.transport.vic.gov.au/dataset/historical-annual-average-daily-traffic-volume . Changed: heavy vehicle AADT per direction doubled to a two-way figure, taken at each segment's midpoint and averaged per H3 hexagon of about 17 km.
  - New Zealand, in `data/region-oceania.js` and `data/region-oceania-lite.js`: NZ Transport Agency Waka Kotahi, State highway traffic monitoring sites, Creative Commons Attribution 4.0 International (CC BY 4.0). https://opendata-nzta.opendata.arcgis.com . Changed: the latest AADT multiplied by the share of heavy vehicles, one-way sites doubled, ramps left out, averaged per H3 hexagon of about 17 km.

Live mode only:

- Basemap tiles from OpenFreeMap (https://openfreemap.org), © OpenMapTiles, © OpenStreetMap contributors.
- Live scans query the public Overpass API (https://overpass-api.de), falling back to the public mirror at maps.mail.ru when it is busy. Data © OpenStreetMap contributors, ODbL 1.0.

Development tools only (in `tools/`, not part of the website):

- **puppeteer-core**: Apache License 2.0. Drives headless Chrome for the smoke test and screenshots.
- **gifenc**: MIT. **pngjs**: MIT. Used to make the README demo GIF.
