/**
 * OpenGeo ZXP Packaging Script
 *
 * Usage:
 *   node scripts/zxp.js [--sign --cert <path.p12> --pass <password>] [--allow-missing]
 *
 * Prerequisites:
 *   - ZXPSignCmd installed (https://github.com/Adobe-Photoshop/SignCmd)
 *   - Certificate file (.p12) for signing (or auto-generated self-signed temp cert)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const RELEASE_DIR = path.join(ROOT, 'release');
const STAGE_DIR = path.join(RELEASE_DIR, 'stage');
let pkgVersion = '1.0.0';
try {
  pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '1.0.0';
} catch (_vErr) { }
const PACKAGE_NAME = `OpenGeo-${pkgVersion}.zxp`;
const PACKAGE_DEST = path.join(RELEASE_DIR, PACKAGE_NAME);

const ZXPSignCmd = process.env.ZXPSignCmd || 'ZXPSignCmd';

function log(msg) {
  console.log('[ZXP] ' + msg);
}

function findZXPSignCmd() {
  for (const candidate of [ZXPSignCmd, 'ZXPSignCmd']) {
    try {
      execFileSync(candidate, ['-help'], { stdio: 'ignore' });
      return candidate;
    } catch (_err) { }
  }
  return null;
}

function buildZXP(cmdBin, sign, certPath, certPass, tsaUrl) {
  log('Packaging ZXP from: ' + STAGE_DIR);

  if (!fs.existsSync(STAGE_DIR)) {
    log('ERROR: release/stage/ not found. Run "node scripts/build.js" first.');
    process.exit(1);
  }

  let activeCertPath = certPath;
  let activeCertPass = certPass;
  if (sign) {
    if (!activeCertPath || !activeCertPass) {
      log('ERROR: --sign requires both --cert <path.p12> and --pass <password>.');
      process.exit(1);
    }
    if (!fs.existsSync(activeCertPath)) {
      log('ERROR: Certificate file not found: ' + activeCertPath);
      process.exit(1);
    }
  }

  if (fs.existsSync(PACKAGE_DEST)) {
    fs.unlinkSync(PACKAGE_DEST);
    log('Removed existing ' + PACKAGE_NAME);
  }

  let tempCertDir = null;
  try {
    if (!sign) {
      tempCertDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opengeo-zxp-'));
      activeCertPath = path.join(tempCertDir, 'selfsigned.p12');
      activeCertPass = crypto.randomBytes(16).toString('hex');
      log('Generating temporary self-signed certificate...');
      execFileSync(cmdBin, [
        '-selfSignedCert', 'US', 'CA', 'OpenGeo', 'OpenGeo', activeCertPass, activeCertPath
      ], { stdio: 'inherit' });
    }

    log('Signing ZXP package...');
    const signArgs = ['-sign', STAGE_DIR, PACKAGE_DEST, activeCertPath, activeCertPass];
    if (tsaUrl) {
      signArgs.push('-tsa', tsaUrl);
    }
    execFileSync(cmdBin, signArgs, { stdio: 'inherit' });

    log('ZXP package created: ' + PACKAGE_DEST);
    log('Size: ' + (fs.statSync(PACKAGE_DEST).size / 1024).toFixed(1) + ' KB');
  } catch (e) {
    log('ERROR: Failed to create ZXP package: ' + (e && e.message ? e.message : e));
    log('Make sure ZXPSignCmd is installed and in PATH.');
    process.exit(1);
  } finally {
    if (tempCertDir) {
      try { fs.rmSync(tempCertDir, { recursive: true, force: true }); } catch (_e) { }
    }
  }
}

// CLI
const args = process.argv.slice(2);
function getFlagValue(argv, flag) {
  const idx = argv.indexOf(flag);
  if (idx < 0 || idx + 1 >= argv.length) return null;
  const val = argv[idx + 1];
  return (typeof val === 'string' && !val.startsWith('--')) ? val : null;
}
const shouldSign = args.includes('--sign');
const allowMissing = args.includes('--allow-missing');
const certPath = getFlagValue(args, '--cert');
const cliPass = getFlagValue(args, '--pass');
if (cliPass) log('WARNING: Passing --pass on CLI may expose credentials in shell history; prefer OPENGEO_ZXP_PASS env var.');
const certPass = cliPass || process.env.OPENGEO_ZXP_PASS || null;
const tsaUrl = getFlagValue(args, '--tsa') || process.env.OPENGEO_ZXP_TSA || null;

const cmdBin = findZXPSignCmd();
if (!cmdBin) {
  log('ERROR: ZXPSignCmd not found in PATH or ZXPSignCmd env.');
  log('To install as unpacked extension, copy release/stage/ to your Adobe CEP extensions directory.');
  process.exit(allowMissing ? 0 : 1);
}

buildZXP(cmdBin, shouldSign, certPath, certPass, tsaUrl);
