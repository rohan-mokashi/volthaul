// Regions the app loads on demand. Shared by fetch-region.mjs and build-region.mjs; the app has its own copy of
// id, name and box in REGIONS (index.html).
// box: [west, south, east, north] in degrees. Download tiles are counted from the box's south-west corner.
// pick: which Natural Earth (ne_50m_admin_0_countries) features belong to the region.
const a3 = (...codes) => f => codes.includes(f.properties.ADM0_A3);

export const REGIONS = {
  europe: {name: 'Europe', box: [-12, 34, 45, 72], pick: f => f.properties.CONTINENT === 'Europe' || ['TUR', 'CYP'].includes(f.properties.ADM0_A3)},
  na: {name: 'North America', box: [-174, 8, -50, 72], pick: a3('USA', 'CAN', 'MEX')},
  oceania: {name: 'Australia and New Zealand', box: [112, -48, 180, -8], pick: a3('AUS', 'NZL')},
};
