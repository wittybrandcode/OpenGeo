class NetworkPolicy {
  static createError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  static validateHttpsUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return { ok: false, error: this.createError('NETWORK_URL_REQUIRED', 'A network URL is required.') };
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:') {
        return { ok: false, error: this.createError('NETWORK_HTTPS_REQUIRED', 'Network requests must use HTTPS.') };
      }
      if (parsed.username || parsed.password) {
        return { ok: false, error: this.createError('NETWORK_URL_CREDENTIALS', 'Credentials are not allowed in network URLs.') };
      }
      const rawHost = String(parsed.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
      const host = rawHost.replace(/\.+$/, '');
      const isPrivateIpv4 = (ip) => (
        /^0\./.test(ip) ||
        /^127\./.test(ip) ||
        /^10\./.test(ip) ||
        /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip) ||
        /^169\.254\./.test(ip) ||
        /^192\.168\./.test(ip) ||
        /^172\.(?:1[6-9]|2\d|3[01])\./.test(ip)
      );
      const isPrivateMappedIpv6 = (h) => {
        const dotMapped = h.match(/^(?:::|::ffff:(?:0:)?|0:0:0:0:0:ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/i);
        if (dotMapped) return isPrivateIpv4(dotMapped[1]);
        const hexMapped = h.match(/^(?:::|::ffff:(?:0:)?|0:0:0:0:0:ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
        if (hexMapped) {
          const hi = parseInt(hexMapped[1], 16);
          const lo = parseInt(hexMapped[2], 16);
          const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          return isPrivateIpv4(ipv4);
        }
        return false;
      };
      const isPrivateHost = !host ||
        host === 'localhost' ||
        /\.localhost$/i.test(host) ||
        /\.local$/i.test(host) ||
        host === '::' ||
        host === '::1' ||
        /^0+(?::0+)*$/.test(host) ||
        /^0+(?::0+)*:1$/.test(host) ||
        isPrivateIpv4(host) ||
        isPrivateMappedIpv6(host) ||
        /^fc[0-9a-f]{2}:|^fd[0-9a-f]{2}:|^fe[89ab][0-9a-f]:/i.test(host);
      if (isPrivateHost) {
        return { ok: false, error: this.createError('NETWORK_HOST_FORBIDDEN', 'Local or private network hosts are not allowed.') };
      }
      return { ok: true, url: parsed.href, origin: parsed.origin };
    } catch (_error) {
      return { ok: false, error: this.createError('NETWORK_URL_INVALID', 'The network URL is invalid.') };
    }
  }

  static validateFinalUrl(originalUrl, responseUrl) {
    const original = this.validateHttpsUrl(originalUrl);
    if (!original.ok) return original;
    if (!responseUrl) return original;
    const finalResult = this.validateHttpsUrl(responseUrl);
    if (!finalResult.ok) {
      return { ok: false, error: this.createError('NETWORK_REDIRECT_REJECTED', 'The response redirected to a non-HTTPS or invalid URL.') };
    }
    return { ok: true, url: finalResult.url, redirected: finalResult.url !== original.url };
  }

  static timeoutMs(value, fallback) {
    const candidate = Number(value);
    const defaultValue = Number(fallback) || 15000;
    return Math.max(1000, Math.min(120000, Number.isFinite(candidate) && candidate > 0 ? candidate : defaultValue));
  }

  static maxBytes(value, fallback) {
    const candidate = Number(value);
    const defaultValue = Number(fallback) || 16 * 1024 * 1024;
    return Math.max(1024, Math.min(64 * 1024 * 1024, Number.isFinite(candidate) && candidate > 0 ? candidate : defaultValue));
  }

  static utf8Bytes(value) {
    const text = String(value || '');
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
    if (typeof Buffer !== 'undefined') return Buffer.byteLength(text, 'utf8');
    return unescape(encodeURIComponent(text)).length;
  }

  static async readBoundedText(response, maxBytesLimit) {
    const limit = this.maxBytes(maxBytesLimit, 16 * 1024 * 1024);
    if (!response) return '';
    try {
      const cl = response.headers && typeof response.headers.get === 'function' ? Number(response.headers.get('content-length')) : NaN;
      if (Number.isFinite(cl) && cl > limit) {
        throw this.createError('NETWORK_PAYLOAD_TOO_LARGE', `Response exceeds ${limit} byte limit.`);
      }
    } catch (clErr) {
      if (clErr && clErr.code === 'NETWORK_PAYLOAD_TOO_LARGE') throw clErr;
    }
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      const chunks = [];
      let total = 0;
      const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
      try {
        while (true) {
          const step = await reader.read();
          if (!step || step.done) break;
          const chunk = step.value;
          const len = chunk ? (chunk.byteLength || chunk.length || 0) : 0;
          total += len;
          if (total > limit) {
            try { await reader.cancel(); } catch (_cErr) {}
            throw this.createError('NETWORK_PAYLOAD_TOO_LARGE', `Response exceeded ${limit} byte limit.`);
          }
          if (chunk) chunks.push(decoder ? decoder.decode(chunk, { stream: true }) : String(chunk));
        }
        if (decoder) chunks.push(decoder.decode());
        return chunks.join('');
      } catch (readErr) {
        if (readErr && readErr.code === 'NETWORK_PAYLOAD_TOO_LARGE') throw readErr;
        throw readErr;
      }
    }
    const text = typeof response.text === 'function' ? await response.text() : '';
    if (this.utf8Bytes(text) > limit) {
      throw this.createError('NETWORK_PAYLOAD_TOO_LARGE', `Response exceeded ${limit} byte limit.`);
    }
    return text;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = NetworkPolicy;

if (typeof window !== 'undefined') window.NetworkPolicy = NetworkPolicy;
