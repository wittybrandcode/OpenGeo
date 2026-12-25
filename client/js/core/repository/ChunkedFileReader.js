/**
 * OpenGeo — ChunkedFileReader (Repository Storage Delegate)
 *
 * Handles file system paths, safe traversal bounds checks,
 * and chunked asynchronous/synchronous dataset reads.
 */

class ChunkedFileReader {
  static _getZlib() {
    try {
      return typeof require !== 'undefined' ? require('zlib') : null;
    } catch (e) {
      return null;
    }
  }

  static _isGzipBuffer(buf) {
    return Boolean(buf && buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b);
  }

  /**
   * Resolves the root assets/data directory within CEP or local Node environment.
   * Preserves leading '/' on macOS/POSIX while stripping it before Windows drive letters.
   * @param {object} pathModule Node.js 'path' module
   * @returns {string|null}
   */
  static resolveDataDir(pathModule) {
    if (!pathModule) return null;
    try {
      const cs = typeof CSInterface !== 'undefined' ? new CSInterface() : (typeof window !== 'undefined' && window.CSInterface ? new window.CSInterface() : null);
      if (cs && typeof window !== 'undefined' && window.SystemPath) {
        const extUri = cs.getSystemPath(window.SystemPath.EXTENSION);
        let extPath = String(extUri || '').replace(/^file:\/\//i, '');
        extPath = decodeURIComponent(extPath);
        if (/^\/[A-Za-z]:/.test(extPath)) {
          extPath = extPath.slice(1);
        }
        return pathModule.join(extPath, 'client', 'assets', 'data').replace(/\\/g, '/');
      }
    } catch (e) {
      /* CSInterface extension path resolution fallback */
    }

    try {
      return pathModule.resolve(__dirname, '../../../assets/data').replace(/\\/g, '/');
    } catch (ex) {
      return null;
    }
  }

  /**
   * Safely resolves a dataset file path, preventing directory traversal attacks.
   * @param {string} filename
   * @param {object} pathModule
   * @param {string} dataDir
   * @returns {string|null} Full sanitized path or null if traversal detected
   */
  static resolveDataFile(filename, pathModule, dataDir) {
    if (!filename || !pathModule || !dataDir) return null;
    const root = pathModule.resolve(dataDir);
    const candidate = pathModule.resolve(root, filename);
    const normalizedRoot = (root + pathModule.sep).toLowerCase();
    const normalizedCandidate = candidate.toLowerCase();
    return normalizedCandidate.indexOf(normalizedRoot) === 0 ? candidate : null;
  }

  /**
   * Reads a JSON (or transparently gzipped .json.gz) file synchronously.
   * @param {string} fullPath
   * @param {object} fsModule
   * @returns {{data: object, bytes: number}|null}
   */
  static readJsonSync(fullPath, fsModule) {
    if (!fsModule || !fullPath) return null;
    let targetPath = fullPath;
    let isGzip = fullPath.endsWith('.gz');
    if (!fsModule.existsSync(targetPath)) {
      if (!isGzip && fsModule.existsSync(fullPath + '.gz')) {
        targetPath = fullPath + '.gz';
        isGzip = true;
      } else {
        return null;
      }
    }
    try {
      const rawBuf = fsModule.readFileSync(targetPath);
      let dataStr;
      if (isGzip || ChunkedFileReader._isGzipBuffer(rawBuf)) {
        const zlib = ChunkedFileReader._getZlib();
        if (!zlib) return null;
        dataStr = zlib.gunzipSync(rawBuf, { maxOutputLength: 32 * 1024 * 1024 }).toString('utf8');
      } else {
        dataStr = Buffer.isBuffer(rawBuf) ? rawBuf.toString('utf8') : String(rawBuf);
      }
      return {
        data: JSON.parse(dataStr),
        bytes: Buffer.isBuffer(rawBuf) ? rawBuf.length : dataStr.length
      };
    } catch (e) {
      console.error(`[ChunkedFileReader] Failed to read/parse ${targetPath}:`, e);
      return null;
    }
  }

  /**
   * Reads a JSON (or transparently gzipped .json.gz) file asynchronously with byte limits.
   * @param {string} fullPath
   * @param {object} fsModule
   * @param {number} [maxBytes=4194304]
   * @returns {Promise<{data: object, bytes: number}|null>}
   */
  static readJsonAsync(fullPath, fsModule, maxBytes = 4194304) {
    if (!fsModule || !fullPath) return Promise.resolve(null);
    const maxInflatedBytes = Math.max(maxBytes * 8, 24 * 1024 * 1024);

    const readCandidate = (targetPath, isGzip, allowGzFallback) => new Promise(resolve => {
      fsModule.stat(targetPath, (statError, stats) => {
        if (statError || !stats || !stats.isFile()) {
          if (allowGzFallback && !isGzip) {
            readCandidate(targetPath + '.gz', true, false).then(resolve);
            return;
          }
          resolve(null);
          return;
        }
        if (stats.size > maxBytes) {
          console.warn(`[ChunkedFileReader] File exceeds ${maxBytes} bytes: ${targetPath}`);
          resolve(null);
          return;
        }

        fsModule.readFile(targetPath, (readError, rawBuf) => {
          if (readError) {
            console.error(`[ChunkedFileReader] Failed to read ${targetPath}:`, readError);
            resolve(null);
            return;
          }
          const needsGunzip = isGzip || ChunkedFileReader._isGzipBuffer(rawBuf);
          const parseText = text => {
            try {
              resolve({
                data: JSON.parse(text),
                bytes: stats.size
              });
            } catch (parseError) {
              console.error(`[ChunkedFileReader] Failed to parse ${targetPath}:`, parseError);
              resolve(null);
            }
          };

          if (!needsGunzip) {
            parseText(Buffer.isBuffer(rawBuf) ? rawBuf.toString('utf8') : String(rawBuf));
            return;
          }

          const zlib = ChunkedFileReader._getZlib();
          if (!zlib) {
            console.error(`[ChunkedFileReader] zlib unavailable to decompress ${targetPath}`);
            resolve(null);
            return;
          }
          zlib.gunzip(rawBuf, { maxOutputLength: maxInflatedBytes }, (gzErr, inflated) => {
            if (gzErr || !inflated) {
              console.error(`[ChunkedFileReader] Failed to decompress ${targetPath}:`, gzErr);
              resolve(null);
              return;
            }
            if (inflated.length > maxInflatedBytes) {
              console.warn(`[ChunkedFileReader] Decompressed payload exceeds ${maxInflatedBytes} bytes: ${targetPath}`);
              resolve(null);
              return;
            }
            parseText(inflated.toString('utf8'));
          });
        });
      });
    });

    return readCandidate(fullPath, fullPath.endsWith('.gz'), !fullPath.endsWith('.gz'));
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ChunkedFileReader;
}
if (typeof window !== 'undefined') {
  window.ChunkedFileReader = ChunkedFileReader;
}
