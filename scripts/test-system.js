#!/usr/bin/env node
/**
 * OpenGeo — Per-System Isolated Test Runner
 *
 * Usage:
 *   npm run test:system -- path-studio
 *   npm run test:system -- 10-route-arc-studio
 *   npm run test:system -- all
 *   npm run test:system -- --isolation-only
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { loadSystemManifests } = require('./assemble-systems');

const ROOT = path.resolve(__dirname, '..');

function resolveTargetSystems(query, manifests) {
  if (!query || query === 'all' || query === '--all') return manifests;
  const q = String(query).trim().toLowerCase();
  const exact = manifests.filter(m => m.id.toLowerCase() === q || m.id.replace(/^\d+-/, '').toLowerCase() === q);
  if (exact.length) return exact;
  return manifests.filter(m => m.id.toLowerCase().includes(q) || String(m.name || '').toLowerCase().includes(q));
}

function runSystemTests(options = {}) {
  const manifests = loadSystemManifests();
  const isolationOnly = Boolean(options.isolationOnly);
  const targets = resolveTargetSystems(options.target, manifests);
  if (!targets.length) {
    throw new Error(`No system matched "${options.target}". Available: ${manifests.map(m => m.id).join(', ')}`);
  }

  const results = [];
  let failed = 0;

  for (const sys of targets) {
    const tests = Array.isArray(sys.tests) ? sys.tests : [];
    const selected = isolationOnly
      ? tests.filter(t => t.includes('.isolation.test.js'))
      : tests;
    for (const relTest of selected) {
      const absTest = path.join(ROOT, relTest);
      if (!fs.existsSync(absTest)) {
        failed++;
        results.push({ system: sys.id, test: relTest, ok: false, durationMs: 0, error: 'Test file missing' });
        continue;
      }
      const start = Date.now();
      const proc = spawnSync(process.execPath, [absTest], {
        cwd: ROOT,
        encoding: 'utf8',
        env: process.env
      });
      const durationMs = Date.now() - start;
      const ok = proc.status === 0;
      if (!ok) failed++;
      results.push({
        system: sys.id,
        test: relTest,
        ok,
        durationMs,
        stdout: proc.stdout || '',
        stderr: proc.stderr || ''
      });
    }
  }

  return { ok: failed === 0, systems: targets.length, totalTests: results.length, failed, results };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const isolationOnly = args.includes('--isolation-only');
  const target = args.find(a => !a.startsWith('--')) || 'all';
  try {
    const out = runSystemTests({ target, isolationOnly });
    for (const r of out.results) {
      const mark = r.ok ? 'PASS' : 'FAIL';
      console.log(`  [${mark}] ${r.system} :: ${r.test} (${r.durationMs}ms)`);
      if (!r.ok) {
        if (r.stdout) console.error(r.stdout);
        if (r.stderr) console.error(r.stderr);
        if (r.error) console.error(r.error);
      }
    }
    console.log(`[OpenGeo] System tests (${target}): ${out.totalTests - out.failed}/${out.totalTests} passed across ${out.systems} system(s).`);
    if (!out.ok) process.exit(1);
  } catch (err) {
    console.error(`[OpenGeo] test:system error: ${err.message}`);
    process.exit(1);
  }
}

module.exports = { runSystemTests, resolveTargetSystems };

