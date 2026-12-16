#!/usr/bin/env node
/**
 * OpenGeo — Deterministic Systems Assembler & Manifest-Driven Registry Validator
 *
 * Single Source of Truth: `systems/<id>/system.manifest.json` (13 vertical systems).
 * - In build mode (`npm run assemble`): loads all per-system manifests, validates
 *   Ring topology (Ring 0 -> Ring 1 -> Ring 2) & 100% asset/script/style/host coverage,
 *   syncs `config/systems.registry.json`, and compiles `client/index.html`.
 * - In check mode (`npm run assemble:check`): verifies byte-exact parity between
 *   `systems/*\/system.manifest.json`, `config/systems.registry.json`, `client/index.html`,
 *   `client/css/style.css`, and `host/index.jsx`.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { buildHtml, verifyHtml } = require('./build-html');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY_PATH = path.join(ROOT, 'config', 'systems.registry.json');
const SYSTEMS_DIR = path.join(ROOT, 'systems');
const CLIENT_DIR = path.join(ROOT, 'client');
const HOST_DIR = path.join(ROOT, 'host');
const TEMPLATE_PATH = path.join(CLIENT_DIR, 'index.template.html');
const STYLE_PATH = path.join(CLIENT_DIR, 'css', 'style.css');
const HOST_INDEX_PATH = path.join(HOST_DIR, 'index.jsx');

function stripQuery(ref) {
  return String(ref || '').split('?')[0].trim().replace(/\\/g, '/');
}

function loadSystemManifests(systemsDir = SYSTEMS_DIR) {
  if (!fs.existsSync(systemsDir)) return [];
  const entries = fs.readdirSync(systemsDir, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));
  const manifests = [];
  for (const entry of entries) {
    const manifestPath = path.join(systemsDir, entry.name, 'system.manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (raw.id !== entry.name) {
      throw new Error(`System manifest id mismatch in systems/${entry.name}/system.manifest.json: declared "${raw.id}"`);
    }
    manifests.push(raw);
  }
  return manifests;
}

function normalizeSystemEntryForRegistry(manifest) {
  const entry = {
    id: manifest.id,
    name: manifest.name,
    ring: manifest.ring,
    dependsOn: manifest.dependsOn || [],
    cssPrefix: manifest.cssPrefix || ''
  };
  if (manifest.domRootId) entry.domRootId = manifest.domRootId;
  entry.globals = manifest.globals || [];
  entry.client = manifest.client || { partials: [], styles: [], scripts: [] };
  entry.host = manifest.host || { includes: [], commands: [] };
  entry.capabilities = manifest.capabilities || { networkFetch: [], networkXhr: [] };
  entry.tests = manifest.tests || [];
  return entry;
}

function loadRegistry(registryPath = REGISTRY_PATH) {
  if (!fs.existsSync(registryPath)) {
    throw new Error(`Systems registry is missing: ${path.relative(ROOT, registryPath)}`);
  }
  const raw = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  if (!raw || !Array.isArray(raw.systems) || !raw.systems.length) {
    throw new Error('Systems registry has no registered systems.');
  }
  return raw;
}

function validateTopology(systems) {
  const errors = [];
  const byId = new Map();
  for (const sys of systems) {
    if (!sys.id || typeof sys.id !== 'string') {
      errors.push('A system entry is missing its id.');
      continue;
    }
    if (byId.has(sys.id)) errors.push(`Duplicate system id: ${sys.id}`);
    if (![0, 1, 2].includes(Number(sys.ring))) errors.push(`Invalid ring (${sys.ring}) on system ${sys.id}`);
    byId.set(sys.id, sys);
  }

  const visiting = new Set();
  const visited = new Set();
  const visit = (id, stack) => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      errors.push(`Cyclic dependency detected: ${stack.concat(id).join(' -> ')}`);
      return;
    }
    visiting.add(id);
    const sys = byId.get(id);
    const deps = Array.isArray(sys.dependsOn) ? sys.dependsOn : [];
    for (const depId of deps) {
      if (!byId.has(depId)) {
        errors.push(`System "${id}" depends on unknown system "${depId}".`);
        continue;
      }
      const dep = byId.get(depId);
      if (sys.ring === 0 && dep.ring >= 0) {
        errors.push(`Ring 0 system "${id}" cannot depend on "${depId}".`);
      } else if (sys.ring === 1 && dep.ring > 1) {
        errors.push(`Ring 1 system "${id}" cannot depend on Ring ${dep.ring} system "${depId}".`);
      } else if (sys.ring === 2 && dep.ring >= 2) {
        errors.push(`Ring 2 system "${id}" cannot depend on peer Ring ${dep.ring} system "${depId}".`);
      }
      visit(depId, stack.concat(id));
    }
    visiting.delete(id);
    visited.add(id);
  };

  for (const id of byId.keys()) visit(id, []);
  return { errors, byId };
}

function validateRegistryCoverage(registry) {
  const errors = [];
  const systems = registry.systems;
  const { errors: topoErrors } = validateTopology(systems);
  errors.push(...topoErrors);

  const ownedScripts = new Map();
  const ownedStyles = new Map();
  const ownedPartials = new Map();
  const ownedHostIncludes = new Map();
  const ownedCommands = new Map();

  const registerUnique = (map, key, sysId, kind) => {
    const clean = stripQuery(key);
    if (!clean) return;
    if (map.has(clean)) {
      errors.push(`Duplicate ${kind} ownership: "${clean}" claimed by both "${map.get(clean)}" and "${sysId}".`);
    } else {
      map.set(clean, sysId);
    }
  };

  for (const sys of systems) {
    const c = sys.client || {};
    const h = sys.host || {};
    for (const s of (c.scripts || [])) {
      registerUnique(ownedScripts, s, sys.id, 'script');
      if (!fs.existsSync(path.join(CLIENT_DIR, stripQuery(s)))) {
        errors.push(`Missing client script in system "${sys.id}": client/${stripQuery(s)}`);
      }
    }
    for (const st of (c.styles || [])) {
      registerUnique(ownedStyles, st, sys.id, 'stylesheet');
      if (!fs.existsSync(path.join(CLIENT_DIR, 'css', stripQuery(st)))) {
        errors.push(`Missing stylesheet in system "${sys.id}": client/css/${stripQuery(st)}`);
      }
    }
    for (const p of (c.partials || [])) {
      registerUnique(ownedPartials, p, sys.id, 'HTML partial');
      if (!fs.existsSync(path.join(CLIENT_DIR, stripQuery(p)))) {
        errors.push(`Missing HTML partial in system "${sys.id}": client/${stripQuery(p)}`);
      }
    }
    for (const inc of (h.includes || [])) {
      registerUnique(ownedHostIncludes, inc, sys.id, 'host include');
      if (!fs.existsSync(path.join(HOST_DIR, stripQuery(inc)))) {
        errors.push(`Missing host include in system "${sys.id}": host/${stripQuery(inc)}`);
      }
    }
    for (const cmd of (h.commands || [])) {
      registerUnique(ownedCommands, cmd, sys.id, 'bridge command');
    }
  }

  const tplRaw = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  const scriptRe = /<script\s+src="([^"]+)"/g;
  let m;
  const tplScripts = new Set();
  while ((m = scriptRe.exec(tplRaw)) !== null) {
    const clean = stripQuery(m[1]);
    tplScripts.add(clean);
    if (!ownedScripts.has(clean)) {
      errors.push(`Unregistered <script> in client/index.template.html: "${clean}" (assign it in systems/*/system.manifest.json).`);
    }
  }
  for (const [scriptRef, sysId] of ownedScripts.entries()) {
    if (!tplScripts.has(scriptRef)) {
      errors.push(`Registered script "${scriptRef}" (system "${sysId}") is not loaded in client/index.template.html.`);
    }
  }

  const cssRaw = fs.readFileSync(STYLE_PATH, 'utf8');
  const importRe = /@import\s+url\(["']([^"']+)["']\)/g;
  const cssImports = new Set();
  while ((m = importRe.exec(cssRaw)) !== null) {
    const clean = stripQuery(m[1]);
    cssImports.add(clean);
    if (!ownedStyles.has(clean)) {
      errors.push(`Unregistered CSS @import in client/css/style.css: "${clean}".`);
    }
  }
  for (const [styleRef, sysId] of ownedStyles.entries()) {
    if (!cssImports.has(styleRef)) {
      errors.push(`Registered stylesheet "${styleRef}" (system "${sysId}") is not imported in client/css/style.css.`);
    }
  }

  const hostRaw = fs.readFileSync(HOST_INDEX_PATH, 'utf8');
  const incRe = /^\s*#include\s+"([^"]+)"\s*$/gm;
  const hostIncs = new Set();
  while ((m = incRe.exec(hostRaw)) !== null) {
    const clean = stripQuery(m[1]);
    hostIncs.add(clean);
    if (!ownedHostIncludes.has(clean)) {
      errors.push(`Unregistered host #include in host/index.jsx: "${clean}".`);
    }
  }
  for (const [incRef, sysId] of ownedHostIncludes.entries()) {
    if (!hostIncs.has(incRef)) {
      errors.push(`Registered host include "${incRef}" (system "${sysId}") is missing from host/index.jsx.`);
    }
  }

  return {
    errors,
    counts: {
      systems: systems.length,
      scripts: ownedScripts.size,
      styles: ownedStyles.size,
      partials: ownedPartials.size,
      hostIncludes: ownedHostIncludes.size,
      commands: ownedCommands.size
    }
  };
}

function assembleSystems(options = {}) {
  const isCheck = Boolean(options.check);
  const regPath = options.registryPath || REGISTRY_PATH;
  const sysDir = options.systemsDir || SYSTEMS_DIR;
  const registry = loadRegistry(regPath);
  const manifests = loadSystemManifests(sysDir);

  if (manifests.length > 0) {
    const syncedSystems = manifests.map(normalizeSystemEntryForRegistry);
    const expectedJson = JSON.stringify(syncedSystems);
    const actualJson = JSON.stringify((registry.systems || []).map(normalizeSystemEntryForRegistry));
    if (isCheck) {
      if (expectedJson !== actualJson) {
        throw new Error('config/systems.registry.json is out of sync with systems/*/system.manifest.json. Run `npm run assemble` to synchronize.');
      }
    } else if (expectedJson !== actualJson) {
      registry.systems = syncedSystems;
      fs.writeFileSync(regPath, JSON.stringify(registry, null, 2) + '\n', 'utf8');
    }
  }

  const coverage = validateRegistryCoverage(registry);
  if (coverage.errors.length) {
    const err = new Error(`Systems assembly validation failed:\n- ${coverage.errors.join('\n- ')}`);
    err.errors = coverage.errors;
    throw err;
  }

  if (isCheck) {
    const htmlCheck = verifyHtml();
    if (!htmlCheck.ok) {
      throw new Error(`HTML parity check failed: ${htmlCheck.reason}`);
    }
    return { ok: true, mode: 'check', counts: coverage.counts, manifests: manifests.length, htmlBytes: htmlCheck.bytes };
  }

  const built = buildHtml();
  return { ok: true, mode: 'build', counts: coverage.counts, manifests: manifests.length, htmlBytes: built.bytes };
}

if (require.main === module) {
  const isCheck = process.argv.includes('--check') || process.argv.includes('check');
  try {
    const res = assembleSystems({ check: isCheck });
    const verb = isCheck ? 'verified' : 'assembled';
    console.log(`[OpenGeo] Systems ${verb}: ${res.counts.systems} systems (${res.manifests} manifests), ${res.counts.scripts} scripts, ${res.counts.styles} styles, ${res.counts.hostIncludes} host modules, ${res.counts.commands} bridge commands (${res.htmlBytes} HTML bytes).`);
  } catch (err) {
    console.error(`[OpenGeo] Systems assembly error: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  loadRegistry,
  loadSystemManifests,
  validateTopology,
  validateRegistryCoverage,
  assembleSystems
};
