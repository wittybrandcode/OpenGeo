#!/usr/bin/env node
/**
 * OpenGeo — Automated Architectural Boundary Auditor (B-01 .. B-07)
 *
 * Mechanically enforces vertical system isolation inside `npm run test:all` and
 * `npm run verify:release` so new features or edits can never silently corrupt
 * existing systems:
 *   B-01: Ring 2 Peer Isolation (ZERO exceptions — no Ring 2 system may reference peer Ring 2 globals)
 *   B-02: No new private `app._*` reach-through outside shrinking legacy allowlist
 *   B-03: Strict 3-Way CSS Namespace Isolation across GeoJSON, Route Arc, and Path Studios
 *   B-04: Unique Bridge Command ownership (every command in bridgeDispatcher.jsx owned by 1 system)
 *   B-05: File-size ceiling (<= 900 lines for new files; shrinking legacy ceiling for existing God-files)
 *   B-06: CEP `--enable-nodejs` Dual-Export Guard (never use `else if (typeof window !== 'undefined')` after module.exports)
 *   B-07: Deterministic Systems Registry & HTML Assembly Parity
 *   B-08: Vertical System Manifest, Handbook & Isolation Test Parity (`systems/*\/system.manifest.json`)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { loadRegistry, loadSystemManifests, assembleSystems } = require('./assemble-systems');

const ROOT = path.resolve(__dirname, '..');
const CLIENT_DIR = path.join(ROOT, 'client');
const HOST_DIR = path.join(ROOT, 'host');

function walkFiles(dir, pred) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'lib' || entry.name === 'data') continue;
      out.push(...walkFiles(full, pred));
    } else if (pred(full)) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source) {
  return String(source || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function auditBoundaries(options = {}) {
  const failures = [];
  const registry = loadRegistry(options.registryPath);
  const systems = registry.systems;

  // B-07: Deterministic Assembly & Registry Parity
  try {
    assembleSystems({ check: true, registryPath: options.registryPath });
  } catch (err) {
    failures.push(`[B-07] ${err.message}`);
  }

  // B-01: Ring 2 Peer Isolation
  // Map every Ring 2 global symbol to its owning Ring 2 system
  const ring2Systems = systems.filter(s => Number(s.ring) === 2);
  const peerGlobals = [];
  for (const sys of ring2Systems) {
    for (const sym of (sys.globals || [])) {
      peerGlobals.push({ sym, owner: sys.id, re: new RegExp(`\\b${sym}\\b`) });
    }
  }
  // Strict ZERO-exception Ring 2 peer isolation (Phase 6 gate)
  for (const sys of ring2Systems) {
    const scripts = (sys.client && sys.client.scripts) || [];
    for (const relScript of scripts) {
      if (relScript.startsWith('lib/')) continue;
      const fullPath = path.join(CLIENT_DIR, relScript.split('?')[0]);
      if (!fs.existsSync(fullPath)) continue;
      const code = stripComments(fs.readFileSync(fullPath, 'utf8'));
      for (const pg of peerGlobals) {
        if (pg.owner === sys.id) continue;
        if (pg.re.test(code)) {
          failures.push(`[B-01] Ring 2 peer coupling violation: "${sys.id}" (client/${relScript}) references "${pg.sym}" owned by "${pg.owner}".`);
        }
      }
    }
  }

  // B-01b: Ring 2 Peer Instance-Property Isolation (this.app.<peerService>)
  const peerInstanceProps = [
    { prop: 'vectorMapManager', owner: '06-search-atlas' },
    { prop: 'geoDataRepository', owner: '06-search-atlas' },
    { prop: 'searchPanel', owner: '06-search-atlas' }
  ];
  for (const sys of ring2Systems) {
    const scripts = (sys.client && sys.client.scripts) || [];
    for (const relScript of scripts) {
      if (relScript.startsWith('lib/')) continue;
      const fullPath = path.join(CLIENT_DIR, relScript.split('?')[0]);
      if (!fs.existsSync(fullPath)) continue;
      const code = stripComments(fs.readFileSync(fullPath, 'utf8'));
      for (const pip of peerInstanceProps) {
        if (pip.owner === sys.id) continue;
        if (new RegExp(`\\b(?:this\\.)?app\\.${pip.prop}\\b`).test(code)) {
          failures.push(`[B-01] Ring 2 peer instance leak: "${sys.id}" (client/${relScript}) references "app.${pip.prop}" owned by "${pip.owner}".`);
        }
      }
    }
  }

  // B-02: No new private `app._*` or 2-hop `app.<svc>._*` reach-through
  const privateAllow = new Set(registry.legacyPrivateAppAllowlist || []);
  const twoHopAllow = new Set([
    'client/js/core/ApplicationCoordinator.js',
    'client/js/core/CompositionController.js',
    'client/js/core/FeatureManager.js',
    'client/js/core/FinalizeController.js',
    'client/js/ui/SearchPanel.js'
  ]);
  const clientJsFiles = walkFiles(path.join(CLIENT_DIR, 'js'), f => f.endsWith('.js'));
  for (const file of clientJsFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const code = stripComments(fs.readFileSync(file, 'utf8'));
    if (/\b(?:this\.)?app\._[A-Za-z0-9_]+/.test(code) && !privateAllow.has(rel)) {
      failures.push(`[B-02] New private app._* reach-through in "${rel}". Expose a clean public service method instead.`);
    }
    if (/\b(?:this\.)?app\.[A-Za-z0-9_]+\._[A-Za-z0-9_]+/.test(code) && !twoHopAllow.has(rel)) {
      failures.push(`[B-02] Private 2-hop app.<svc>._* reach-through in "${rel}". Expose a public method on the service or SystemContext.`);
    }
  }

  // B-03: Strict 5-Way CSS Namespace Isolation across Spatial Pins, GeoJSON, Route Arc, Path, and Camera Motion Studios
  const studioCssRules = [
    { id: '08-spatial-pins', forbidden: /(?<![a-z0-9-])(?:route-[a-z0-9-]+|geojson-[a-z0-9-]+|ps-[a-z0-9-]+|cm-[a-z0-9-]+)\b/g, own: '.og-studio-* / .pin-*' },
    { id: '09-geojson-studio', forbidden: /(?<![a-z0-9-])(?:route-[a-z0-9-]+|ps-[a-z0-9-]+|cm-[a-z0-9-]+|pin-[a-z0-9-]+)\b/g, own: '.og-studio-* / .geojson-*' },
    { id: '10-route-arc-studio', forbidden: /(?<![a-z0-9-])(?:geojson-[a-z0-9-]+|ps-[a-z0-9-]+|cm-[a-z0-9-]+|pin-[a-z0-9-]+)\b/g, own: '.og-studio-* / .route-*' },
    { id: '11-path-studio', forbidden: /(?<![a-z0-9-])(?:route-[a-z0-9-]+|geojson-[a-z0-9-]+|cm-[a-z0-9-]+|pin-[a-z0-9-]+)\b/g, own: '.og-studio-* / .ps-*' },
    { id: '13-camera-motion-studio', forbidden: /(?<![a-z0-9-])(?:route-[a-z0-9-]+|geojson-[a-z0-9-]+|ps-[a-z0-9-]+|pin-[a-z0-9-]+)\b/g, own: '.cm-*' }
  ];
  for (const rule of studioCssRules) {
    const sys = systems.find(s => s.id === rule.id);
    if (!sys || !sys.client) continue;
    const files = [
      ...(sys.client.partials || []).map(p => 'client/' + p),
      ...(sys.client.styles || []).map(s => 'client/css/' + s),
      ...(sys.client.scripts || []).map(s => 'client/' + s)
    ];
    for (const rel of files) {
      const full = path.join(ROOT, rel);
      if (!fs.existsSync(full)) continue;
      const raw = fs.readFileSync(full, 'utf8');
      rule.forbidden.lastIndex = 0;
      const matches = new Set();
      let mm;
      while ((mm = rule.forbidden.exec(raw)) !== null) {
        matches.add(mm[0]);
      }
      if (matches.size > 0) {
        failures.push(`[B-03] CSS cross-studio leak in "${rel}" (${rule.id}): references peer studio classes [${Array.from(matches).slice(0, 8).join(', ')}] instead of ${rule.own}.`);
      }
    }
  }

  // B-04: Every command registered in host/modules/bridgeDispatcher.jsx must belong to exactly 1 system
  const bdPath = path.join(HOST_DIR, 'modules', 'bridgeDispatcher.jsx');
  const bdRaw = fs.readFileSync(bdPath, 'utf8');
  const dispatcherCmds = new Set();
  const cmdRe = /'([a-zA-Z0-9_]+\.[a-zA-Z0-9_]+)'\s*:/g;
  let cm;
  while ((cm = cmdRe.exec(bdRaw)) !== null) {
    dispatcherCmds.add(cm[1]);
  }
  const registryCmds = new Map();
  for (const sys of systems) {
    for (const cmd of ((sys.host && sys.host.commands) || [])) {
      registryCmds.set(cmd, sys.id);
    }
  }
  for (const cmd of dispatcherCmds) {
    if (!registryCmds.has(cmd)) {
      failures.push(`[B-04] Unowned Bridge command "${cmd}" in host/modules/bridgeDispatcher.jsx (declare owner in config/systems.registry.json).`);
    }
  }
  for (const [cmd, owner] of registryCmds.entries()) {
    if (!dispatcherCmds.has(cmd)) {
      failures.push(`[B-04] Registry command "${cmd}" (owner "${owner}") is not registered in host/modules/bridgeDispatcher.jsx.`);
    }
  }

  // B-05: File-size ceiling (<= 900 lines default, shrinking legacy ceilings)
  const sizePolicy = registry.fileSizePolicy || {};
  const defaultMax = Number(sizePolicy.defaultMaxLines) || 900;
  const legacyCeilings = sizePolicy.legacyCeilings || {};
  const sizedFiles = [
    ...clientJsFiles,
    ...walkFiles(path.join(CLIENT_DIR, 'css', 'modules'), f => f.endsWith('.css')),
    ...walkFiles(path.join(HOST_DIR, 'modules'), f => f.endsWith('.jsx'))
  ];
  for (const file of sizedFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    const cap = Object.prototype.hasOwnProperty.call(legacyCeilings, rel) ? Number(legacyCeilings[rel]) : defaultMax;
    if (lines > cap) {
      failures.push(`[B-05] File-size ceiling exceeded: "${rel}" has ${lines} lines (limit ${cap}). Split into cohesive sub-modules.`);
    }
  }

  // B-06: CEP `--enable-nodejs` Dual-Export Guard (catches single- and multi-line forms)
  const badDualExportRe = /module\.exports\s*=[\s\S]{0,180}?else\s+if\s*\(\s*typeof\s+window\s*!==\s*['"]undefined['"]\s*\)/;
  for (const file of clientJsFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    if (badDualExportRe.test(raw)) {
      failures.push(`[B-06] CEP --enable-nodejs dual-export bug in "${rel}": replace \`else if (typeof window !== 'undefined')\` with an independent \`if (typeof window !== 'undefined')\` statement.`);
    }
  }

  // B-07b: Filesystem Orphan Client JS Check (every client/js/*.js must be owned by a manifest script or worker)
  const ownedClientFiles = new Set();
  for (const sys of systems) {
    const c = sys.client || {};
    for (const s of (c.scripts || [])) ownedClientFiles.add('client/' + String(s).split('?')[0]);
    for (const w of (c.workers || [])) ownedClientFiles.add('client/' + String(w).split('?')[0]);
  }
  for (const file of clientJsFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (!ownedClientFiles.has(rel)) {
      failures.push(`[B-07b] Orphan client JS file "${rel}" is not claimed in any system.manifest.json (scripts or workers).`);
    }
  }

  // B-08: Vertical System Manifest, Handbook & Isolation Test Parity
  const manifests = loadSystemManifests();
  if (manifests.length !== systems.length) {
    failures.push(`[B-08] Vertical system manifest count mismatch: found ${manifests.length} in systems/*/system.manifest.json, expected ${systems.length}.`);
  }
  for (const manifest of manifests) {
    const readmePath = path.join(ROOT, 'systems', manifest.id, 'README.md');
    if (!fs.existsSync(readmePath)) {
      failures.push(`[B-08] Missing developer handbook: systems/${manifest.id}/README.md`);
    }
    const tests = Array.isArray(manifest.tests) ? manifest.tests : [];
    const hasIsoTest = tests.some(t => t.includes('.isolation.test.js'));
    if (!hasIsoTest) {
      failures.push(`[B-08] System "${manifest.id}" must declare a dedicated .isolation.test.js in system.manifest.json.`);
    }
    for (const relTest of tests) {
      if (!fs.existsSync(path.join(ROOT, relTest))) {
        failures.push(`[B-08] Missing test declared by "${manifest.id}": ${relTest}`);
      }
    }
  }

  if (failures.length) {
    const err = new Error(`Architectural boundary audit failed (${failures.length} violation(s)):\n- ${failures.join('\n- ')}`);
    err.failures = failures;
    throw err;
  }

  return {
    ok: true,
    systems: systems.length,
    manifests: manifests.length,
    ring2Systems: ring2Systems.length,
    auditedJsFiles: clientJsFiles.length,
    auditedBridgeCommands: dispatcherCmds.size
  };
}

if (require.main === module) {
  try {
    const res = auditBoundaries();
    console.log(`[OpenGeo] Boundary audit passed: ${res.systems} systems (${res.ring2Systems} Ring-2 isolated), ${res.auditedJsFiles} client JS files, ${res.auditedBridgeCommands} bridge commands verified.`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { auditBoundaries };
