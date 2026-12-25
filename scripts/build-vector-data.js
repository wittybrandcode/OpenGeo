/*
 * Converts the checked-in Natural Earth GeoJSON source files to OpenGeo's
 * compact, Web-Mercator runtime contract. This script is deliberately manual:
 * builds/release verification never require the network.
 *
 * Expected input files (downloaded from nvkelso/natural-earth-vector):
 *   scripts/vector-data-sources/ne_50m_* or ne_10m_* (selected with --scale)
 */
const fs = require('fs');
const path = require('path');
const bboxClip = require('@turf/bbox-clip').default || require('@turf/bbox-clip');
const turfUnion = require('@turf/union').default || require('@turf/union');
const { feature, featureCollection } = require('@turf/helpers');

const root = path.resolve(__dirname, '..');
const requestedScale = process.argv.find(argument => argument.indexOf('--scale=') === 0);
const requestedDataDir = process.argv.find(argument => argument.indexOf('--data-dir=') === 0);
const scale = requestedScale ? requestedScale.split('=')[1] : '50m';
if (scale !== '50m' && scale !== '10m') throw new Error('Supported scales are 50m and 10m.');
const sourceDir = path.join(root, 'scripts', 'vector-data-sources', 'natural-earth', scale);
const policyPath = path.join(root, 'scripts', 'vector-data-sources', 'CARTOGRAPHY_POLICY.json');
const dataDir = requestedDataDir ? path.resolve(requestedDataDir.slice('--data-dir='.length))
  : path.join(root, 'client', 'assets', 'data');
const outputPath = path.join(dataDir, `world_vector_layers_${scale}.json`);
const MAP_SIZE = 262144;

function readWesternSaharaSplitLatitude() {
  if (!fs.existsSync(policyPath)) return 27.666666666666668;
  const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  const profile = Array.isArray(policy && policy.activeProfiles)
    ? policy.activeProfiles.find(p => p && p.status === 'active-locked' &&
        Array.isArray(p.affectedIso3) && p.affectedIso3.includes('MAR') && p.affectedIso3.includes('ESH'))
    : null;
  if (!profile || !profile.build || !Number.isFinite(profile.build.splitLatitude)) {
    throw new Error('Locked MAR/ESH cartography profile splitLatitude is missing.');
  }
  return profile.build.splitLatitude;
}

function geometryBboxLonLat(geometry) {
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  const visit = (coords) => {
    if (!Array.isArray(coords) || !coords.length) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      if (coords[0] < minLon) minLon = coords[0];
      if (coords[0] > maxLon) maxLon = coords[0];
      if (coords[1] < minLat) minLat = coords[1];
      if (coords[1] > maxLat) maxLat = coords[1];
      return;
    }
    for (let i = 0; i < coords.length; i++) visit(coords[i]);
  };
  if (geometry && geometry.coordinates) visit(geometry.coordinates);
  return [minLon, minLat, maxLon, maxLat];
}

function isWesternSaharaBermBorder(borderFeature) {
  const props = (borderFeature && borderFeature.properties) || {};
  const fc = String(props.FEATURECLA || props.featurecla || '').toLowerCase();
  if (!fc.includes('line of control')) return false;
  const left = String(props.ADM0_LEFT || '').toLowerCase();
  const right = String(props.ADM0_RIGHT || '').toLowerCase();
  if ((left.includes('sahara') && right.includes('morocco')) ||
      (left.includes('morocco') && right.includes('sahara'))) {
    return true;
  }
  const [minLon, minLat, maxLon, maxLat] = geometryBboxLonLat(borderFeature && borderFeature.geometry);
  return Number.isFinite(minLon) && minLon >= -18 && maxLon <= -8 && minLat >= 20 && maxLat <= 28.5;
}

function applyWesternSaharaSeparatedProfile(rawCountries, rawBorders, splitLat) {
  const mar = rawCountries.find(f => {
    const p = (f && f.properties) || {};
    return p.ISO_A3 === 'MAR' || p.ADM0_A3 === 'MAR';
  });
  const esh = rawCountries.find(f => {
    const p = (f && f.properties) || {};
    return p.ISO_A3 === 'ESH' || p.ADM0_A3 === 'SAH';
  });
  if (!mar || !mar.geometry || !esh || !esh.geometry) {
    throw new Error(`Unable to locate MAR/ESH features in ${scale} countries source.`);
  }

  const northMorocco = bboxClip(feature(mar.geometry), [-180, splitLat, 180, 90]);
  const southMorocco = bboxClip(feature(mar.geometry), [-180, -90, 180, splitLat]);
  const completeWesternSahara = turfUnion(featureCollection([southMorocco, feature(esh.geometry)]));
  if (!northMorocco || !northMorocco.geometry || !completeWesternSahara || !completeWesternSahara.geometry) {
    throw new Error(`Unable to apply MAR/ESH separated profile for ${scale} vector preview.`);
  }

  const adjustedCountries = rawCountries.map(item => {
    if (item === mar) return Object.assign({}, item, { geometry: northMorocco.geometry });
    if (item === esh) return Object.assign({}, item, { geometry: completeWesternSahara.geometry });
    return item;
  });

  // Extract the exact horizontal split segment along splitLat so the preview
  // basemap border aligns pixel-for-pixel with the locked MAR/ESH country outlines.
  const splitLons = [];
  const collectSplit = (coords) => {
    if (!Array.isArray(coords) || !coords.length) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      if (Math.abs(coords[1] - splitLat) < 1e-5) splitLons.push(coords[0]);
      return;
    }
    for (let i = 0; i < coords.length; i++) collectSplit(coords[i]);
  };
  collectSplit(northMorocco.geometry.coordinates);
  if (splitLons.length < 2) {
    throw new Error(`Unable to determine MAR/ESH horizontal border span for ${scale}.`);
  }
  const westLon = Math.min(...splitLons);
  const eastLon = Math.max(...splitLons);

  const filteredBorders = rawBorders.filter(borderFeature => !isWesternSaharaBermBorder(borderFeature));
  filteredBorders.push({
    type: 'Feature',
    properties: {
      NAME: 'Morocco - Western Sahara',
      ADM0_LEFT: 'Western Sahara',
      ADM0_RIGHT: 'Morocco',
      FEATURECLA: 'International boundary (OpenGeo western-sahara-separated-v1)',
      TYPE: 'Land'
    },
    geometry: {
      type: 'LineString',
      coordinates: [[westLon, splitLat], [eastLon, splitLat]]
    }
  });

  return { countries: adjustedCountries, borders: filteredBorders };
}

function readGeoJson(filename) {
  const filePath = path.join(sourceDir, filename);
  if (!fs.existsSync(filePath)) throw new Error(`Missing vector source: ${filePath}`);
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!data || !Array.isArray(data.features)) throw new Error(`Invalid FeatureCollection: ${filename}`);
  return data.features;
}

function projectPoint(point) {
  if (!Array.isArray(point) || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return null;
  const lng = point[0];
  const lat = Math.max(-85.05112878, Math.min(85.05112878, point[1]));
  const sinLat = Math.sin(lat * Math.PI / 180);
  const x = ((lng + 180) / 360) * MAP_SIZE;
  const y = ((1 - Math.log((1 + sinLat) / (1 - sinLat)) / (2 * Math.PI)) / 2) * MAP_SIZE;
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

function convertLine(line, minimumPoints) {
  if (!Array.isArray(line)) return null;
  const result = [];
  for (let index = 0; index < line.length; index++) {
    const point = projectPoint(line[index]);
    if (!point) continue;
    const previous = result[result.length - 1];
    if (!previous || previous[0] !== point[0] || previous[1] !== point[1]) result.push(point);
  }
  return result.length >= minimumPoints ? result : null;
}

function geometryToRings(geometry, closed) {
  if (!geometry || !geometry.type || !Array.isArray(geometry.coordinates)) return [];
  const lines = [];
  const add = (coordinates) => {
    const line = convertLine(coordinates, closed ? 3 : 2);
    if (line) lines.push(line);
  };
  if (geometry.type === 'Polygon' || geometry.type === 'MultiLineString') {
    geometry.coordinates.forEach(add);
  } else if (geometry.type === 'MultiPolygon') {
    geometry.coordinates.forEach(polygon => polygon.forEach(add));
  } else if (geometry.type === 'LineString') {
    add(geometry.coordinates);
  }
  return lines;
}

function labelPoint(properties) {
  const lng = Number(properties.LABEL_X);
  const lat = Number(properties.LABEL_Y);
  return Number.isFinite(lng) && Number.isFinite(lat) ? projectPoint([lng, lat]) : null;
}

function featureIdentity(properties, fallback) {
  return {
    iso2: properties.ISO_A2 || properties.ADM0_A3_US || '',
    iso3: properties.ISO_A3 || properties.ADM0_A3 || '',
    name: properties.NAME || properties.ADMIN || fallback,
    nameLong: properties.NAME_LONG || properties.NAME || properties.ADMIN || fallback,
    nameAr: properties.NAME_AR || ''
  };
}

function convertFeatures(features, options) {
  const converted = [];
  features.forEach((feature, index) => {
    const properties = feature.properties || {};
    const rings = geometryToRings(feature.geometry, options.closed);
    if (!rings.length) return;
    const identity = featureIdentity(properties, `${options.id} ${index + 1}`);
    converted.push({
      id: `${options.id}-${index + 1}`,
      iso2: identity.iso2,
      iso3: identity.iso3,
      name: identity.name,
      nameLong: identity.nameLong,
      nameAr: identity.nameAr,
      label: options.includeLabels ? labelPoint(properties) : null,
      isClosed: options.closed,
      rings
    });
  });
  return converted;
}

function build() {
  const splitLat = readWesternSaharaSplitLatitude();
  const rawCountries = readGeoJson(`ne_${scale}_admin_0_countries.geojson`);
  const rawBorders = readGeoJson(`ne_${scale}_admin_0_boundary_lines_land.geojson`);
  const profiled = applyWesternSaharaSeparatedProfile(rawCountries, rawBorders, splitLat);
  const countries = convertFeatures(profiled.countries, { id: 'land', closed: true, includeLabels: true });
  const borders = convertFeatures(profiled.borders, { id: 'border', closed: false, includeLabels: false });
  const coastlines = convertFeatures(readGeoJson(`ne_${scale}_coastline.geojson`), { id: 'coast', closed: false, includeLabels: false });
  const result = {
    version: '2.0.0',
    mapSize: MAP_SIZE,
    source: {
      name: 'Natural Earth Vector',
      scale: '1:' + scale,
      license: 'public-domain',
      generatedBy: 'scripts/build-vector-data.js',
      cartographyProfile: 'western-sahara-separated-v1',
      layers: [`ne_${scale}_admin_0_countries`, `ne_${scale}_admin_0_boundary_lines_land`, `ne_${scale}_coastline`]
    },
    layers: {
      land: { isClosed: true, features: countries },
      borders: { isClosed: false, features: borders },
      coastlines: { isClosed: false, features: coastlines }
    }
  };
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(result), 'utf8');
  console.log(`[OpenGeo] Vector data built: land=${countries.length}, borders=${borders.length}, coastlines=${coastlines.length}`);
}

build();
