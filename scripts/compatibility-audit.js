const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const defaultPolicyPath = path.join(root, 'config', 'compatibility-policy.json');
const defaultManifestPath = path.join(root, 'CSXS', 'manifest.xml');
const defaultReportPath = path.join(root, 'release', 'compatibility-report.json');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function parseManifest(source) {
  const host = source.match(/<Host\s+Name="AEFT"\s+Version="([^"]+)"\s*\/>/);
  const runtime = source.match(/<RequiredRuntime\s+Name="CSXS"\s+Version="([^"]+)"\s*\/>/);
  const flags = Array.from(source.matchAll(/<Parameter>([^<]+)<\/Parameter>/g), match => match[1].trim());
  return {
    hostId: host ? 'AEFT' : null,
    hostRange: host ? host[1] : null,
    runtimeName: runtime ? 'CSXS' : null,
    runtimeVersion: runtime ? runtime[1] : null,
    flags
  };
}

function walk(directory, predicate) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(fullPath, predicate));
    else if (predicate(fullPath)) files.push(fullPath);
  }
  return files;
}

function findDuplicateHostFunctions(hostFileSources) {
  const declarations = new Map();
  const duplicates = [];
  const fnPattern = /(?:^|\n)\s*function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  for (const { file, source } of hostFileSources) {
    const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    let match;
    while ((match = fnPattern.exec(stripped)) !== null) {
      const fnName = match[1];
      if (!declarations.has(fnName)) declarations.set(fnName, []);
      declarations.get(fnName).push(file);
    }
  }
  for (const [fnName, owners] of declarations.entries()) {
    if (owners.length > 1) {
      duplicates.push(`${fnName} (${owners.join(', ')})`);
    }
  }
  return duplicates;
}

function findEs3AntiPatterns(hostCode) {
  const issues = [];
  const codeNoStrings = hostCode
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
  if (/\bObject\.keys\s*\(/.test(codeNoStrings)) issues.push('Object.keys() is ES5, not ES3');
  if (/\.(?:forEach|map|filter|some|every|reduce)\s*\(/.test(codeNoStrings)) issues.push('ES5 Array iteration method in host JSX');
  if (/\.\s*(?:trim|startsWith|endsWith|includes)\s*\(/.test(codeNoStrings)) issues.push('ES5/ES6 String helper in host JSX');
  if (/,\s*[}\]]/.test(codeNoStrings)) issues.push('Trailing comma in object/array literal breaks ES3');
  if (/(?:return|[(,=!?&|:;])\s*\/(?:\\.|[^\/\\\r\n\[])*\[(?:\\.|[^\]\/\r\n])*\/(?:\\.|[^\]\r\n])*\](?:\\.|[^\/\\\r\n])*\/[gim]*(?:\s*[.;,)\]}])/.test(codeNoStrings)) {
    issues.push('Unescaped slash (/) inside regex character class [...] causes Syntax Error in ExtendScript ES3');
  }
  return issues;
}

function sourceInventory(projectRoot = root) {
  const clientRoot = path.join(projectRoot, 'client');
  const jsFiles = walk(clientRoot, file => file.endsWith('.js'));
  const hostFiles = walk(path.join(projectRoot, 'host'), file => file.endsWith('.jsx'));
  const read = relativePath => fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
  const combined = jsFiles.map(file => fs.readFileSync(file, 'utf8')).join('\n');
  const app = read('client/js/app.js');
  const stitcher = read('client/js/engine/MegaTileStitcher.js');
  const lucide = read('client/lib/lucide.min.js');
  const networkFiles = [
    read('client/js/tiles/TileTransport.js'),
    read('client/js/ui/SearchPanel.js')
  ].join('\n');
  const hostFileSources = hostFiles.map(file => ({
    file: path.relative(projectRoot, file).replace(/\\/g, '/'),
    source: fs.readFileSync(file, 'utf8')
  }));
  const hostSource = hostFileSources.map(item => item.source).join('\n');
  const hostCode = hostSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const duplicateHostFunctions = findDuplicateHostFunctions(hostFileSources);
  const extendScriptEs3AntiPatterns = findEs3AntiPatterns(hostCode);
  const hostIndexSource = read('host/index.jsx');
  const hasJsonPolyfill = /#include\s+"modules\/json2\.jsx"/.test(hostIndexSource) &&
    fs.existsSync(path.join(projectRoot, 'host/modules/json2.jsx'));
  const hostUnescapedNonAscii = hostFileSources
    .filter(({ file, source }) => {
      const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      return /[^\x00-\x7F]/.test(stripped) && source.charCodeAt(0) !== 0xFEFF;
    })
    .map(item => item.file);
  return {
    javascriptFiles: jsFiles.length,
    extendScriptFiles: hostFiles.length,
    modernSyntax: {
      optionalChaining: /\?\./.test(lucide),
      objectSpread: /\{\.\.\./.test(lucide),
      asyncAwait: /\basync\b/.test(combined) && /\bawait\b/.test(combined)
    },
    nodeBuiltins: Array.from(new Set(Array.from(combined.matchAll(/require\(['"]([^'"]+)['"]\)/g), match => match[1]))).sort(),
    fallbacks: {
      resizeObserver: /if\s*\(window\.ResizeObserver\)/.test(app) && /_listen\(window,\s*['"]resize['"]/.test(app),
      workerOffscreenCanvas: /typeof window\.Worker\s*!==\s*['"]undefined['"]/.test(stitcher) &&
        /typeof OffscreenCanvas\s*!==\s*['"]undefined['"]/.test(stitcher) &&
        /Main Thread Fallback/.test(stitcher),
      xhrTransport: /XMLHttpRequest/.test(networkFiles),
      hostJsonPolyfill: hasJsonPolyfill
    },
    extendScriptLegacySyntax: !/(^|[^.$\w])(let|const|class)\s|=>|`/.test(hostCode),
    duplicateHostFunctions,
    extendScriptEs3AntiPatterns,
    hostUnescapedNonAscii
  };
}

function auditCompatibility(options = {}) {
  const policyPath = options.policyPath || defaultPolicyPath;
  const manifestPath = options.manifestPath || defaultManifestPath;
  const policy = readJson(policyPath);
  const manifest = parseManifest(fs.readFileSync(manifestPath, 'utf8'));
  const inventory = sourceInventory(options.root || root);
  const failures = [];

  if (manifest.hostId !== policy.host.id) failures.push(`Manifest host must be ${policy.host.id}.`);
  if (manifest.hostRange !== policy.host.manifestRange) failures.push(`Manifest host range must be ${policy.host.manifestRange}.`);
  if (manifest.runtimeName !== policy.runtime.name) failures.push(`Manifest runtime must be ${policy.runtime.name}.`);
  if (manifest.runtimeVersion !== policy.runtime.minimumVersion) failures.push(`Manifest runtime must be ${policy.runtime.minimumVersion}.`);
  for (const flag of policy.runtime.requiredManifestFlags) {
    if (!manifest.flags.includes(flag)) failures.push(`Manifest flag is missing: ${flag}.`);
  }
  if (!inventory.modernSyntax.optionalChaining || !inventory.modernSyntax.objectSpread || !inventory.modernSyntax.asyncAwait) {
    failures.push('Modern JavaScript syntax inventory is incomplete; review the CEP baseline before changing the contract.');
  }
  for (const [feature, available] of Object.entries(inventory.fallbacks)) {
    if (!available) failures.push(`Required compatibility fallback is missing: ${feature}.`);
  }
  if (!inventory.extendScriptLegacySyntax) failures.push('Host JSX contains syntax outside the legacy ExtendScript baseline.');
  if (inventory.duplicateHostFunctions && inventory.duplicateHostFunctions.length) {
    failures.push(`Duplicate global ExtendScript functions detected: ${inventory.duplicateHostFunctions.join('; ')}.`);
  }
  if (inventory.extendScriptEs3AntiPatterns && inventory.extendScriptEs3AntiPatterns.length) {
    failures.push(`ExtendScript ES3 compatibility issue(s): ${inventory.extendScriptEs3AntiPatterns.join('; ')}.`);
  }
  if (inventory.hostUnescapedNonAscii && inventory.hostUnescapedNonAscii.length) {
    failures.push(`BOM-less non-ASCII literals in ExtendScript host file(s): ${inventory.hostUnescapedNonAscii.join(', ')}.`);
  }
  const allowedNodeBuiltins = new Set(['buffer', 'crypto', 'fs', 'os', 'path', 'process', 'zlib']);
  const unexpectedBuiltins = inventory.nodeBuiltins.filter(moduleName => !allowedNodeBuiltins.has(moduleName));
  if (unexpectedBuiltins.length) failures.push(`Unexpected client Node modules: ${unexpectedBuiltins.join(', ')}.`);
  if (!policy.sources.length || policy.sources.some(source => !/^https:\/\/github\.com\/Adobe-CEP\//.test(source.url))) {
    failures.push('Compatibility sources must be official Adobe CEP HTTPS resources.');
  }

  const report = {
    schemaVersion: '1.0.0',
    decisionId: policy.decisionId,
    status: failures.length ? 'failed' : 'passed',
    manifest,
    supportContract: {
      host: policy.host,
      runtime: policy.runtime,
      capabilities: policy.capabilities
    },
    inventory,
    locallyProbedEnvironments: policy.locallyProbedEnvironments,
    sources: policy.sources,
    failures
  };
  return report;
}

function writeReport(reportPath = defaultReportPath, options = {}) {
  const report = auditCompatibility(options);
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return report;
}

if (require.main === module) {
  try {
    const report = writeReport();
    if (report.failures.length) {
      report.failures.forEach(failure => console.error(`FAIL: ${failure}`));
      process.exit(1);
    }
    console.log(`[OpenGeo] Compatibility contract passed: AE ${report.manifest.hostRange}, ${report.manifest.runtimeName} ${report.manifest.runtimeVersion}, ${report.inventory.javascriptFiles} JavaScript files.`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = {
  auditCompatibility,
  findDuplicateHostFunctions,
  findEs3AntiPatterns,
  parseManifest,
  sourceInventory,
  writeReport
};
