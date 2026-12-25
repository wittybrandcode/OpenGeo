'use strict';

/**
 * OpenGeo Master Automated QA Runner
 * Executes all test suites and generates the unified sign-off report.
 */

const { spawnSync } = require('child_process');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');

const suites = [
  { name: 'Smoke, Security & Regression Suite', script: 'scripts/test.js' },
  { name: 'Functional Core: Pure Math & Geometry Suite', script: 'scripts/tests/geometry/pure-math.test.js' },
  { name: '4K Tile Pipeline & Fault-Injection Suite', script: 'scripts/tests/tile-pipeline/fault-injection.test.js' },
  { name: 'Viewport Resize & Camera Event Suite', script: 'scripts/tests/map/viewport-resize.test.js' },
  { name: 'Vector Rigging & Expression Architecture Suite', script: 'scripts/tests/vector/vector-rigging.test.js' },
  { name: 'Project Maps & Thumbnail Architecture Suite', script: 'scripts/tests/project-maps/project-maps.test.js' },
  { name: 'Universal Geo Link & Coordinate Parser Suite', script: 'scripts/tests/map/universal-geo-parser.test.js' },
  { name: 'Download Telemetry HUD Suite', script: 'scripts/tests/ui/download-telemetry.test.js' },
  { name: 'Tooltip Manager & Z-Index Suite', script: 'scripts/tests/ui/tooltip-manager.test.js' },
  { name: '3D Map Pitch & Horizon Architecture Suite', script: 'scripts/tests/map/pitch-3d.test.js' },
  { name: 'End-to-End Production Stress Suite', script: 'scripts/tests/e2e/production-stress.test.js' },
  { name: 'FSM Governance & Lifecycle Safety Suite', script: 'scripts/tests/fsm/fsm-lifecycle.test.js' },
  { name: 'Tile Zoom Blending & Color Discrepancy Suite', script: 'scripts/tests/tile-pipeline/tile-blending.test.js' },
  { name: 'Navigation Drift & Screen-Space Velocity Suite', script: 'scripts/tests/map/navigation-drift.test.js' },
  { name: 'Finalize Decomposition & Delegate Wiring Suite', script: 'scripts/tests/finalize/finalize-decomposition.test.js' },
  { name: 'Vector Studio 10m Quality & Isolation Suite', script: 'scripts/tests/vector/vector-studio-quality.test.js' },
  { name: 'Vector Ultra OSM Quality & Integration Suite', script: 'scripts/tests/vector/vector-ultra-osm.test.js' },
  { name: 'Live Country Highlight & Vector Preview Suite', script: 'scripts/tests/vector/live-country-highlight.test.js' },
  { name: 'Continents Outlines & Effect Controls Suite', script: 'scripts/tests/vector/continents-and-transforms.test.js' },
  { name: 'GeoJSON Elevation & Bloc Merge Suite', script: 'scripts/tests/vector/geojson-elevation.test.js' },
  { name: 'AE Sync Camera Math Regression Suite', script: 'scripts/ae-sync-camera-regression.js' },
  { name: 'Tile Pipeline Baseline Architecture Suite', script: 'scripts/tests/tile-pipeline/verify-red-baseline.js' },
  { name: 'Camera Motion Studio Suite', script: 'scripts/tests/camera-motion/camera-motion.test.js' },
  { name: 'Camera Optical DOF Suite', script: 'scripts/tests/map/camera-dof.test.js' },
  { name: 'Interactive Country Atlas Suite', script: 'scripts/tests/vector/interactive-country-atlas.test.js' },
  { name: 'Local GeoJSON Library Suite', script: 'scripts/tests/vector/geojson-library.test.js' },
  { name: 'Admin Boundary & Region Search Suite', script: 'scripts/tests/vector/admin-boundary-service.test.js' },
  { name: 'Vector Anchor-Centered Stroke Precision Suite', script: 'scripts/tests/vector/vector-stroke-precision.test.js' },
  { name: 'Per-System Vertical Isolation Suites (All 14 Systems)', script: 'scripts/test-system.js', args: ['--isolation-only'] },
  { name: 'Post-Audit Remediation Behavioral Regression Suite', script: 'scripts/tests/regression/post-audit-remediation.test.js' },
  { name: 'Universal 3-Tier Zero-Rebuild Live Sync Suite', script: 'scripts/tests/regression/universal-live-sync.test.js' },
  { name: 'Universal Range Slider Input & Stepper Suite', script: 'scripts/tests/ui/range-slider-stepper.test.js' },
  { name: 'Universal Label Timing & IN/OUT Markers Suite', script: 'scripts/tests/regression/label-timing-markers.test.js' },
  { name: 'Production Release Audit Remediation Suite', script: 'scripts/tests/regression/release-audit-remediation.test.js' }
];

console.log('================================================================');
console.log('🚀 [OpenGeo] Launching Unified Master Quality Assurance Runner');
console.log('================================================================\n');

let allPassed = true;
const summary = [];

for (const suite of suites) {
  console.log(`▶ Executing Suite: ${suite.name} (${suite.script})...`);
  const start = Date.now();
  const extraArgs = Array.isArray(suite.args) ? suite.args : [];
  const result = spawnSync(process.execPath, [path.join(projectRoot, suite.script), ...extraArgs], {
    cwd: projectRoot,
    encoding: 'utf8',
    env: process.env
  });
  const duration = Date.now() - start;

  if (result.status === 0) {
    console.log(`  ✅ [PASSED] ${suite.name} in ${duration}ms\n`);
    summary.push({ name: suite.name, status: 'PASSED', duration });
  } else {
    console.error(`  ❌ [FAILED] ${suite.name} in ${duration}ms`);
    console.error(result.stdout || '');
    console.error(result.stderr || '');
    allPassed = false;
    summary.push({ name: suite.name, status: 'FAILED', duration });
  }
}

console.log('================================================================');
console.log('📊 MASTER QA EXECUTION SUMMARY');
console.log('================================================================');
for (const item of summary) {
  const icon = item.status === 'PASSED' ? '✅' : '❌';
  console.log(` ${icon} [${item.status}] - ${item.name} (${item.duration}ms)`);
}
console.log('================================================================');

if (!allPassed) {
  console.error('\n❌ ONE OR MORE TEST SUITES FAILED. ABORTING DEPLOYMENT.');
  process.exit(1);
} else {
  console.log('\n🎉 ALL MASTER SUITES PASSED (100% GREEN). READY FOR SIGN-OFF.\n');
  process.exit(0);
}
