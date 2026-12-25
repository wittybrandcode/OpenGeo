const fs = require('fs');
const path = require('path');
const runtimeDataContract = require('./runtime-data-contract');

const STAGE_DIR = path.resolve(__dirname, '..', 'release', 'stage');

console.log('====================================');
console.log('[OpenGeo] Verifying Package Integrity...');
console.log('====================================');

if (!fs.existsSync(STAGE_DIR)) {
  console.error('❌ Stage directory missing. Run build first.');
  process.exit(1);
}

// 1. Core structural files
const coreFiles = [
  'CSXS/manifest.xml',
  'client/index.html',
  'host/index.jsx'
];

let failed = false;

try {
  const runtimeData = runtimeDataContract.verifyRuntimeData(path.join(STAGE_DIR, 'client', 'assets', 'data'));
  if (!runtimeData.ok) {
    runtimeData.failures.forEach(message => console.error(`❌ Runtime data: ${message}`));
    failed = true;
  }
} catch (error) {
  console.error(`❌ Runtime data verification crashed: ${error.message}`);
  failed = true;
}

coreFiles.forEach(file => {
  const p = path.join(STAGE_DIR, file);
  if (!fs.existsSync(p)) {
    console.error(`❌ Missing core file: ${file}`);
    failed = true;
  }
});

function existsExactCase(rootDir, relPath) {
  const parts = String(relPath || '').replace(/\\/g, '/').split('/').filter(Boolean);
  let cur = rootDir;
  for (const part of parts) {
    if (!fs.existsSync(cur)) return false;
    const entries = fs.readdirSync(cur);
    if (!entries.includes(part)) return false;
    cur = path.join(cur, part);
  }
  return fs.existsSync(cur);
}

// 2. Parse index.html and ensure assets exist (exact macOS case-sensitive match)
const htmlPath = path.join(STAGE_DIR, 'client', 'index.html');
if (fs.existsSync(htmlPath)) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  
  // Find scripts
  const scriptRegex = /<script\s+[^>]*src="([^"]+)"/g;
  let match;
  while ((match = scriptRegex.exec(html)) !== null) {
    const src = match[1];
    if (src.startsWith('http')) continue;
    const cleanRel = src.split(/[?#]/)[0];
    if (!existsExactCase(path.join(STAGE_DIR, 'client'), cleanRel)) {
      console.error(`❌ Broken or case-mismatched script link in index.html: ${src}`);
      failed = true;
    }
  }

  // Find styles
  const linkRegex = /<link\s+[^>]*href="([^"]+)"/g;
  while ((match = linkRegex.exec(html)) !== null) {
    const href = match[1];
    if (href.startsWith('http')) continue;
    const cleanRel = href.split(/[?#]/)[0];
    if (!existsExactCase(path.join(STAGE_DIR, 'client'), cleanRel)) {
      console.error(`❌ Broken or case-mismatched style link in index.html: ${href}`);
      failed = true;
    }
  }
}

// 2b. Manifest & version parity
try {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
  const expectedVer = pkg.version;
  const manifestXml = fs.readFileSync(path.join(STAGE_DIR, 'CSXS', 'manifest.xml'), 'utf8');
  const bundleVer = (manifestXml.match(/ExtensionBundleVersion="([^"]+)"/) || [])[1];
  const extVer = (manifestXml.match(/<Extension\s+Id="com\.opengeo\.map\.panel"\s+Version="([^"]+)"/) || [])[1];
  if (bundleVer !== expectedVer || extVer !== expectedVer) {
    console.error(`❌ Manifest version mismatch: package=${expectedVer}, bundle=${bundleVer}, extension=${extVer}`);
    failed = true;
  }
  const extProp = path.join(STAGE_DIR, 'CSXS', 'extension.properties');
  if (fs.existsSync(extProp)) {
    const propVer = (fs.readFileSync(extProp, 'utf8').match(/version=([^\r\n]+)/) || [])[1];
    if (propVer !== expectedVer) {
      console.error(`❌ extension.properties version mismatch: expected=${expectedVer}, got=${propVer}`);
      failed = true;
    }
  }
  const lockPath = path.resolve(__dirname, '..', 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    const rootLockVer = lock.version;
    const pkgLockVer = lock.packages && lock.packages[''] ? lock.packages[''].version : rootLockVer;
    if (rootLockVer !== expectedVer || pkgLockVer !== expectedVer) {
      console.error(`❌ package-lock.json version mismatch: package=${expectedVer}, lock=${rootLockVer}, packages[""]=${pkgLockVer}`);
      failed = true;
    }
  }
  const cfgPath = path.join(STAGE_DIR, 'client', 'js', 'config.js');
  if (fs.existsSync(cfgPath)) {
    const cfgVer = (fs.readFileSync(cfgPath, 'utf8').match(/version\s*:\s*['"]([^'"]+)['"]/) || [])[1];
    if (cfgVer !== expectedVer) {
      console.error(`❌ client/js/config.js version mismatch: expected=${expectedVer}, got=${cfgVer}`);
      failed = true;
    }
  }
  const vmPath = path.join(STAGE_DIR, 'client', 'js', 'core', 'VersionMigrations.js');
  if (fs.existsSync(vmPath)) {
    const vmVer = (fs.readFileSync(vmPath, 'utf8').match(/app\s*:\s*['"]([^'"]+)['"]/) || [])[1];
    if (vmVer !== expectedVer) {
      console.error(`❌ VersionMigrations.js app version mismatch: expected=${expectedVer}, got=${vmVer}`);
      failed = true;
    }
  }
} catch (verErr) {
  console.error(`❌ Version parity check crashed: ${verErr.message}`);
  failed = true;
}

// 3. Recursive Security & Hygiene Checks
const disallowedNames = new Set(['.debug', '.DS_Store', 'Thumbs.db', 'desktop.ini', 'temp', 'node_modules', '.env']);
const disallowedPattern = /\.(map|p12|pfx|key|pem|log|test\.js)$/i;

function scanDisallowed(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (disallowedNames.has(entry.name) || disallowedPattern.test(entry.name)) {
      console.error(`❌ Security failure: Disallowed item found in build: ${path.relative(STAGE_DIR, fullPath)}`);
      failed = true;
      continue;
    }
    if (entry.isDirectory()) scanDisallowed(fullPath);
  }
}
scanDisallowed(STAGE_DIR);

if (failed) {
  console.error('\n❌ VERIFICATION FAILED. Do not distribute this build.');
  process.exit(1);
} else {
  console.log('✅ Package Verified Successfully!');
  process.exit(0);
}
