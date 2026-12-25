const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const runtimeDataContract = require('./runtime-data-contract');
const { buildHtml } = require('./build-html');

const ROOT = path.resolve(__dirname, '..');
const STAGE_DIR = path.join(ROOT, 'release', 'stage');
const SOURCE_DATA_DIR = path.join(ROOT, 'client', 'assets', 'data');
const runtimeDataManifest = runtimeDataContract.loadManifest(SOURCE_DATA_DIR);

const compressionStats = {
  files: 0,
  rawBytes: 0,
  gzBytes: 0
};

/**
 * Produces a cross-platform deterministic gzip stream by zeroing the MTIME
 * header bytes (4-7) and setting OS header byte (9) to 0xFF (unknown).
 */
function gzipDeterministic(buffer) {
  const compressed = zlib.gzipSync(buffer, { level: 9 });
  compressed[4] = 0;
  compressed[5] = 0;
  compressed[6] = 0;
  compressed[7] = 0;
  compressed[9] = 0xff;
  return compressed;
}

// Directories and files to copy
const INCLUDES = [
  'client',
  'host',
  'CSXS'
];

// Patterns to exclude
const EXCLUDES = [
  '.debug',
  '.env',
  '.agents',
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
  'node_modules',
  'src',
  'dist',
  'temp',
  'tests',
  '.git',
  'client/partials',
  'client/index.template.html'
];

const EXCLUDE_EXT_PATTERN = /\.(map|p12|pfx|key|pem|log|test\.js)$/i;

function shouldExclude(sourcePath) {
  const relativePath = path.relative(ROOT, sourcePath).replace(/\\/g, '/');
  const baseName = path.basename(sourcePath);
  if (EXCLUDE_EXT_PATTERN.test(baseName)) return true;
  for (const exclude of EXCLUDES) {
    if (relativePath === exclude || relativePath.startsWith(exclude + '/')) {
      return true;
    }
    if (baseName === exclude) {
      return true;
    }
  }
  return false;
}

function copyRecursiveSync(src, dest) {
  if (shouldExclude(src)) return;

  const stats = fs.statSync(src);
  const isDirectory = stats.isDirectory();

  let shouldGzipVectorData = false;
  if (!isDirectory) {
    const resolvedSource = path.resolve(src);
    const dataRoot = path.resolve(SOURCE_DATA_DIR) + path.sep;
    if (resolvedSource.indexOf(dataRoot) === 0) {
      const relativeDataPath = path.relative(SOURCE_DATA_DIR, resolvedSource).replace(/\\/g, '/');
      if (!runtimeDataContract.isAllowedRuntimeFile(relativeDataPath, runtimeDataManifest)) {
        console.log(`  ↷ Skipped build-only data: ${relativeDataPath}`);
        return;
      }
      if (relativeDataPath.endsWith('.json') && relativeDataPath !== 'RUNTIME_DATA_MANIFEST.json') {
        shouldGzipVectorData = true;
      }
    }
  }

  if (isDirectory) {
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    fs.readdirSync(src).forEach(childItemName => {
      copyRecursiveSync(path.join(src, childItemName), path.join(dest, childItemName));
    });
  } else if (shouldGzipVectorData) {
    const rawBuffer = fs.readFileSync(src);
    const gzBuffer = gzipDeterministic(rawBuffer);
    fs.writeFileSync(dest + '.gz', gzBuffer);
    compressionStats.files += 1;
    compressionStats.rawBytes += rawBuffer.length;
    compressionStats.gzBytes += gzBuffer.length;
  } else {
    fs.copyFileSync(src, dest);
    console.log(`  ✅ Copied: ${path.relative(ROOT, src)}`);
  }
}

function build() {
  console.log('====================================');
  console.log('[OpenGeo] Starting Build Pipeline...');
  console.log('====================================');

  // 0. Compile deterministic client/index.html from client/index.template.html + client/partials/*.html
  const htmlBuild = buildHtml();
  console.log(`[OpenGeo] Compiled client/index.html (${htmlBuild.includedFiles.length} partials, ${htmlBuild.bytes} bytes).`);

  // 1. Clean the stage directory
  if (fs.existsSync(STAGE_DIR)) {
    console.log('[OpenGeo] Cleaning old stage directory...');
    fs.rmSync(STAGE_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(STAGE_DIR, { recursive: true });

  // 2. Copy allowed directories
  console.log('[OpenGeo] Copying source files to stage...');
  INCLUDES.forEach(item => {
    const srcPath = path.join(ROOT, item);
    const destPath = path.join(STAGE_DIR, item);
    if (fs.existsSync(srcPath)) {
      copyRecursiveSync(srcPath, destPath);
    } else {
      console.error(`  ❌ Critical Error: Missing core directory ${item}`);
      process.exit(1);
    }
  });

  if (compressionStats.files > 0) {
    const rawMb = (compressionStats.rawBytes / (1024 * 1024)).toFixed(2);
    const gzMb = (compressionStats.gzBytes / (1024 * 1024)).toFixed(2);
    const pct = ((1 - compressionStats.gzBytes / compressionStats.rawBytes) * 100).toFixed(1);
    console.log(`[OpenGeo] Compressed ${compressionStats.files} vector JSON files: ${rawMb} MB → ${gzMb} MB (-${pct}%)`);
  }

  console.log('====================================');
  console.log(`[OpenGeo] Build complete → ${STAGE_DIR}`);
  console.log('====================================');
}

function clean() {
  console.log('====================================');
  console.log('[OpenGeo] Cleaning stage directory...');
  console.log('====================================');
  if (fs.existsSync(STAGE_DIR)) {
    fs.rmSync(STAGE_DIR, { recursive: true, force: true });
    console.log(`[OpenGeo] Stage directory cleaned: ${STAGE_DIR}`);
  } else {
    console.log('[OpenGeo] Stage directory already clean.');
  }
}

if (process.argv.includes('--clean') || process.argv.includes('clean')) {
  clean();
} else {
  build();
}
