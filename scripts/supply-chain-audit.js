const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..');
const lockPath = path.join(root, 'package-lock.json');
const packagePath = path.join(root, 'package.json');
const defaultOutputPath = path.join(root, 'release', 'sbom.cdx.json');

const VENDORED_RUNTIME_MANIFEST = [
  {
    name: 'lucide',
    version: '1.31.0',
    license: 'ISC',
    relPath: 'client/lib/lucide.min.js',
    bomRef: 'pkg:generic/lucide@1.31.0?file=client/lib/lucide.min.js'
  },
  {
    name: '@turf/turf',
    version: 'vendored-bundle',
    license: 'MIT',
    relPath: 'client/lib/turf.min.js',
    bomRef: 'pkg:generic/turf@vendored-bundle?file=client/lib/turf.min.js'
  },
  {
    name: 'opengeo-csinterface-adapter',
    version: '1.0.0',
    license: 'MIT',
    relPath: 'client/lib/CSInterface.js',
    bomRef: 'pkg:generic/opengeo-csinterface-adapter@1.0.0?file=client/lib/CSInterface.js'
  }
];

function normalizeSpdxLicense(id) {
  const raw = String(id || '').trim();
  if (raw === 'BDS-3-Clause') return 'BSD-3-Clause';
  return raw;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function auditVendoredLibraries(repoRoot = root) {
  const failures = [];
  const libDir = path.join(repoRoot, 'client', 'lib');
  const expectedRelPaths = new Set(VENDORED_RUNTIME_MANIFEST.map(item => item.relPath));

  if (!fs.existsSync(libDir)) {
    throw new Error(`Vendored library directory missing: ${libDir}`);
  }
  for (const entry of fs.readdirSync(libDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const rel = `client/lib/${entry.name}`;
    if (!expectedRelPaths.has(rel)) {
      failures.push(`Unregistered vendored library in client/lib: ${rel}`);
    }
  }

  const components = VENDORED_RUNTIME_MANIFEST.map(item => {
    const absPath = path.join(repoRoot, item.relPath);
    if (!fs.existsSync(absPath)) {
      failures.push(`Declared vendored library is missing: ${item.relPath}`);
      return null;
    }
    const stat = fs.statSync(absPath);
    return {
      type: 'library',
      'bom-ref': item.bomRef,
      name: item.name,
      version: item.version,
      scope: 'required',
      licenses: [{ license: { id: normalizeSpdxLicense(item.license) } }],
      hashes: [{ alg: 'SHA-256', content: sha256File(absPath) }],
      properties: [
        { name: 'opengeo:dependency-scope', value: 'vendored-runtime' },
        { name: 'opengeo:path', value: item.relPath },
        { name: 'opengeo:bytes', value: String(stat.size) }
      ]
    };
  }).filter(Boolean);

  if (failures.length) {
    const error = new Error(`Vendored library audit failed:\n- ${failures.join('\n- ')}`);
    error.failures = failures;
    throw error;
  }
  return components;
}

function packageNameFromLockPath(lockEntryPath) {
  return String(lockEntryPath || '').replace(/^node_modules\//, '');
}

function purl(name, version) {
  if (name.charAt(0) === '@') {
    const parts = name.split('/');
    return `pkg:npm/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts.slice(1).join('/'))}@${encodeURIComponent(version)}`;
  }
  return `pkg:npm/${encodeURIComponent(name)}@${encodeURIComponent(version)}`;
}

function auditLockfile(lockfile, packageJson) {
  const failures = [];
  if (!lockfile || lockfile.lockfileVersion !== 3) failures.push('package-lock.json must use lockfileVersion 3.');
  const packages = lockfile && lockfile.packages && typeof lockfile.packages === 'object' ? lockfile.packages : {};
  const rootEntry = packages[''] || {};
  const runtimeDependencies = Object.keys(packageJson.dependencies || rootEntry.dependencies || {});
  if (runtimeDependencies.length) failures.push(`Runtime dependencies are not permitted in the CEP stage: ${runtimeDependencies.join(', ')}`);
  const declaredDev = Object.keys(packageJson.devDependencies || {}).sort();
  const lockedDev = Object.keys(rootEntry.devDependencies || {}).sort();
  if (declaredDev.join('|') !== lockedDev.join('|')) failures.push('package.json and package-lock.json devDependencies differ.');

  const components = [];
  for (const entryPath of Object.keys(packages).filter(Boolean).sort()) {
    const entry = packages[entryPath] || {};
    const name = packageNameFromLockPath(entryPath);
    if (!entry.version) failures.push(`${name} has no locked version.`);
    if (!entry.resolved || !/^https:\/\/registry\.npmjs\.org\//.test(entry.resolved)) failures.push(`${name} is not pinned to the HTTPS npm registry.`);
    if (!entry.integrity || !/^sha512-/.test(entry.integrity)) failures.push(`${name} has no SHA-512 lock integrity.`);
    if (entry.dev !== true) failures.push(`${name} is not marked development-only.`);
    if (!entry.license) failures.push(`${name} has no recorded license.`);
    if (entry.hasInstallScript === true) failures.push(`${name} declares an install script and requires explicit review.`);
    components.push({ entryPath, name, entry });
  }
  if (failures.length) {
    const error = new Error(`Supply-chain audit failed:\n- ${failures.join('\n- ')}`);
    error.failures = failures;
    throw error;
  }
  return { components, runtimeDependencies, declaredDev };
}

function buildSbom(lockfile, packageJson, auditResult, vendoredComponents = []) {
  const refs = new Map();
  for (const component of auditResult.components) refs.set(component.name, purl(component.name, component.entry.version));
  const npmComponents = auditResult.components.map(component => ({
    type: 'library',
    'bom-ref': refs.get(component.name),
    name: component.name,
    version: component.entry.version,
    scope: 'excluded',
    purl: refs.get(component.name),
    licenses: [{ license: { id: normalizeSpdxLicense(component.entry.license) } }],
    properties: [
      { name: 'opengeo:dependency-scope', value: 'build-only' },
      { name: 'npm:integrity', value: component.entry.integrity },
      { name: 'npm:resolved', value: component.entry.resolved }
    ]
  }));
  const components = npmComponents.concat(Array.isArray(vendoredComponents) ? vendoredComponents : []);
  const dependencies = auditResult.components.map(component => ({
    ref: refs.get(component.name),
    dependsOn: Object.keys(component.entry.dependencies || {}).map(name => refs.get(name)).filter(Boolean).sort()
  }));
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: {
      component: {
        type: 'application',
        name: packageJson.name,
        version: packageJson.version,
        'bom-ref': `pkg:npm/${encodeURIComponent(packageJson.name)}@${encodeURIComponent(packageJson.version)}`
      },
      properties: [
        { name: 'opengeo:runtime-npm-dependencies', value: '0' },
        { name: 'opengeo:vendored-runtime-libraries', value: String((vendoredComponents || []).length) },
        { name: 'opengeo:stage-includes-node-modules', value: 'false' }
      ]
    },
    components,
    dependencies
  };
}

function generateSbom(outputPath = defaultOutputPath) {
  const lockfile = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  const auditResult = auditLockfile(lockfile, packageJson);
  const vendoredComponents = auditVendoredLibraries(root);
  const sbom = buildSbom(lockfile, packageJson, auditResult, vendoredComponents);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(sbom, null, 2) + '\n', 'utf8');
  return {
    outputPath,
    componentCount: sbom.components.length,
    buildOnlyCount: auditResult.components.length,
    vendoredCount: vendoredComponents.length,
    runtimeDependencyCount: auditResult.runtimeDependencies.length,
    sbom
  };
}

if (require.main === module) {
  try {
    const result = generateSbom();
    console.log(`[OpenGeo] Supply-chain audit passed: ${result.buildOnlyCount} build-only components, ${result.vendoredCount} vendored runtime libraries, ${result.runtimeDependencyCount} runtime npm dependencies; SBOM written to ${path.relative(root, result.outputPath)}.`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { auditLockfile, auditVendoredLibraries, buildSbom, generateSbom, normalizeSpdxLicense, purl };
