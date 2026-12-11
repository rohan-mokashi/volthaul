# Third-party notices

Loaded from public CDNs at runtime (not copied into this folder):

- **MapLibre GL JS 4.7.1**: BSD-3-Clause. Copyright (c) 2023 MapLibre contributors. https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt
- **h3-js 4.1.0**: Apache License 2.0, including its patent grant. Copyright Uber Technologies, Inc. https://github.com/uber/h3-js/blob/master/LICENSE
- **Barlow and Barlow Condensed** (via Google Fonts): SIL Open Font License 1.1. Copyright The Barlow Project Authors.

Data bundled in `data/`:

- `data/india.js`, `data/roads-india.js`, `data/region-europe.js` and `data/region-us.js`: © OpenStreetMap contributors, Open Database License 1.0. https://www.openstreetmap.org/copyright
- `data/base.js` and `data/places.js`: Natural Earth, public domain. https://www.naturalearthdata.com

Live mode only:

- Basemap tiles from OpenFreeMap (https://openfreemap.org), © OpenMapTiles, © OpenStreetMap contributors.
- Live scans query the public Overpass API (https://overpass-api.de), falling back to the public mirror at maps.mail.ru when it is busy. Data © OpenStreetMap contributors, ODbL 1.0.

Development tools only (in `tools/`, not part of the website):

- **puppeteer-core**: Apache License 2.0. Drives headless Chrome for the smoke test and screenshots.
- **gifenc**: MIT. **pngjs**: MIT. Used to make the README demo GIF.
