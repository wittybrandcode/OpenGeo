'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadSystemManifests } = require('../../scripts/assemble-systems');

const ROOT = path.resolve(__dirname, '..', '..');

function stripComments(source) {
  return String(source || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function assertSystemContract(systemId, extraChecks) {
  const allManifests = loadSystemManifests();
  const manifest = allManifests.find(m => m.id === systemId);
  assert.ok(manifest, `Manifest missing for system "${systemId}"`);

  // 1. README.md must exist
  const readmePath = path.join(ROOT, 'systems', systemId, 'README.md');
  assert.strictEqual(fs.existsSync(readmePath), true, `Missing systems/${systemId}/README.md`);

  // 2. Every declared file must exist
  const c = manifest.client || {};
  const h = manifest.host || {};
  for (const rel of (c.scripts || [])) {
    assert.strictEqual(fs.existsSync(path.join(ROOT, 'client', rel)), true, `Missing script client/${rel}`);
  }
  for (const rel of (c.styles || [])) {
    assert.strictEqual(fs.existsSync(path.join(ROOT, 'client', 'css', rel)), true, `Missing style client/css/${rel}`);
  }
  for (const rel of (c.partials || [])) {
    assert.strictEqual(fs.existsSync(path.join(ROOT, 'client', rel)), true, `Missing partial client/${rel}`);
  }
  for (const rel of (h.includes || [])) {
    const abs = path.join(ROOT, 'host', rel);
    assert.strictEqual(fs.existsSync(abs), true, `Missing host include host/${rel}`);
    const raw = fs.readFileSync(abs, 'utf8');
    // Host JSX strict ES3 ASCII check
    const nonAscii = raw.match(/[^\x00-\x7f]/);
    assert.strictEqual(nonAscii, null, `Non-ASCII character found in host/${rel}`);
  }

  // 3. Bridge command registration check
  if (Array.isArray(h.commands) && h.commands.length) {
    const dispatcherSrc = fs.readFileSync(path.join(ROOT, 'host', 'modules', 'bridgeDispatcher.jsx'), 'utf8');
    for (const cmd of h.commands) {
      assert.strictEqual(dispatcherSrc.includes(`'${cmd}'`), true, `Bridge command "${cmd}" missing from bridgeDispatcher.jsx`);
    }
  }

  // 4. Ring 2 peer isolation check (B-01)
  if (Number(manifest.ring) === 2) {
    const peerGlobals = [];
    for (const peer of allManifests) {
      if (Number(peer.ring) !== 2 || peer.id === systemId) continue;
      for (const sym of (peer.globals || [])) {
        peerGlobals.push({ sym, owner: peer.id, re: new RegExp(`\\b${sym}\\b`) });
      }
    }
    for (const rel of (c.scripts || [])) {
      if (rel.startsWith('lib/')) continue;
      const code = stripComments(fs.readFileSync(path.join(ROOT, 'client', rel), 'utf8'));
      for (const pg of peerGlobals) {
        assert.strictEqual(pg.re.test(code), false, `[B-01] ${systemId} (${rel}) references peer "${pg.sym}" (${pg.owner})`);
      }
    }
  }

  // 5. CEP --enable-nodejs dual-export check (B-06)
  const iifeRe = /^\s*(?:\/\*[\s\S]*?\*\/\s*)*\(?\s*function\s*\(\s*\)\s*\{/;
  const badDualRe = /module\.exports\s*=[^;\n]+;?\s*\}?\s*else\s+if\s*\(\s*typeof\s+window\s*!==\s*['"]undefined['"]\s*\)/;
  for (const rel of (c.scripts || [])) {
    if (rel.startsWith('lib/')) continue;
    const raw = fs.readFileSync(path.join(ROOT, 'client', rel), 'utf8');
    if (iifeRe.test(raw)) {
      assert.strictEqual(badDualRe.test(raw), false, `[B-06] Bad CEP dual-export in client/${rel}`);
    }
  }

  // 6. Optional system-specific behavioral checks
  if (typeof extraChecks === 'function') {
    extraChecks({ ROOT, manifest, assert, fs, path, vm });
  }

  console.log(`[PASS] System isolation verified: ${systemId} (Ring ${manifest.ring}, ${(c.scripts || []).length} scripts, ${(h.includes || []).length} host modules)`);
}

module.exports = { ROOT, assertSystemContract };

