#!/usr/bin/env node
/**
 * OpenGeo — Deterministic HTML Partials Compiler
 *
 * Compiles `client/index.template.html` + `client/partials/*.html` into the
 * single runtime entry point `client/index.html` required by Adobe CEP.
 *
 * Characteristics:
 *  - Zero external dependencies.
 *  - Strict path-confinement guard (includes must reside under `client/partials/`).
 *  - Deterministic LF output with byte-exact `--check` verification for CI & release.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CLIENT_DIR = path.join(ROOT, 'client');
const PARTIALS_DIR = path.join(CLIENT_DIR, 'partials');
const TEMPLATE_PATH = path.join(CLIENT_DIR, 'index.template.html');
const OUTPUT_PATH = path.join(CLIENT_DIR, 'index.html');

const INCLUDE_RE = /^[ \t]*<!--\s*@include\s+([^\s]+)\s*-->[ \t]*$/gm;

function normalizeLf(text) {
  return String(text || '').replace(/\r\n/g, '\n');
}

function resolveSafePartial(relativeRef) {
  const cleanRef = String(relativeRef || '').trim().replace(/\\/g, '/');
  if (!cleanRef || cleanRef.includes('..') || !cleanRef.startsWith('partials/') || !cleanRef.endsWith('.html')) {
    throw new Error(`Invalid HTML partial path: "${relativeRef}" (must be under partials/*.html)`);
  }
  const resolved = path.resolve(CLIENT_DIR, cleanRef);
  const partialsRoot = path.resolve(PARTIALS_DIR) + path.sep;
  if (!resolved.startsWith(partialsRoot)) {
    throw new Error(`HTML partial escapes partials directory: "${relativeRef}"`);
  }
  if (!fs.existsSync(resolved)) {
    throw new Error(`Missing HTML partial: ${cleanRef}`);
  }
  return resolved;
}

function compileHtml(templatePath = TEMPLATE_PATH) {
  if (!fs.existsSync(templatePath)) {
    throw new Error(`HTML template not found: ${path.relative(ROOT, templatePath)}`);
  }
  const templateRaw = normalizeLf(fs.readFileSync(templatePath, 'utf8'));
  const includedFiles = [];
  const seen = new Set();

  const compiled = templateRaw.replace(INCLUDE_RE, (_fullMatch, relRef) => {
    const partialPath = resolveSafePartial(relRef);
    const relKey = path.relative(CLIENT_DIR, partialPath).replace(/\\/g, '/');
    if (seen.has(relKey)) {
      throw new Error(`Duplicate HTML partial include detected: ${relKey}`);
    }
    seen.add(relKey);
    includedFiles.push(relKey);
    const partialBody = normalizeLf(fs.readFileSync(partialPath, 'utf8'));
    // Strip a single trailing newline so surrounding line breaks in index.template.html are preserved cleanly
    return partialBody.endsWith('\n') ? partialBody.slice(0, -1) : partialBody;
  });

  if (includedFiles.length === 0) {
    throw new Error('No @include directives were expanded from client/index.template.html.');
  }
  return { html: compiled, includedFiles };
}

function buildHtml(options = {}) {
  const { html, includedFiles } = compileHtml(options.templatePath || TEMPLATE_PATH);
  const outPath = options.outputPath || OUTPUT_PATH;
  fs.writeFileSync(outPath, html, 'utf8');
  return {
    outputPath: outPath,
    bytes: Buffer.byteLength(html, 'utf8'),
    includedFiles
  };
}

function verifyHtml(options = {}) {
  const { html, includedFiles } = compileHtml(options.templatePath || TEMPLATE_PATH);
  const outPath = options.outputPath || OUTPUT_PATH;
  if (!fs.existsSync(outPath)) {
    return { ok: false, reason: 'client/index.html is missing. Run `npm run build:html`.', includedFiles };
  }
  const current = normalizeLf(fs.readFileSync(outPath, 'utf8'));
  if (current !== html) {
    return {
      ok: false,
      reason: 'client/index.html is out of sync with client/index.template.html / client/partials/*.html. Run `npm run build:html`.',
      includedFiles
    };
  }
  return { ok: true, bytes: Buffer.byteLength(html, 'utf8'), includedFiles };
}

if (require.main === module) {
  const isCheck = process.argv.includes('--check') || process.argv.includes('check');
  try {
    if (isCheck) {
      const res = verifyHtml();
      if (!res.ok) {
        console.error(`[OpenGeo] HTML Check FAILED: ${res.reason}`);
        process.exit(1);
      }
      console.log(`[OpenGeo] HTML partials verified (${res.includedFiles.length} partials, ${res.bytes} bytes).`);
    } else {
      const res = buildHtml();
      console.log(`[OpenGeo] Built client/index.html from ${res.includedFiles.length} partials (${res.bytes} bytes).`);
    }
  } catch (err) {
    console.error(`[OpenGeo] HTML build error: ${err.message}`);
    process.exit(1);
  }
}

module.exports = { compileHtml, buildHtml, verifyHtml };

