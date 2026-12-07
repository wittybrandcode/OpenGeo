// ============================================================================
// OpenGeo ExtendScript Host: ES3 JSON Polyfill (no built-in JSON in AE ES3)
// ============================================================================
(function (root) {
  if (typeof root.JSON === 'object' && root.JSON &&
      typeof root.JSON.parse === 'function' &&
      typeof root.JSON.stringify === 'function') {
    return;
  }

  var escapable = /[\\\"\u0000-\u001f\u007f-\u009f\u00ad\u0600-\u0604\u070f\u17b4\u17b5\u200c-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff0-\uffff]/g;
  var meta = {
    '\b': '\\b',
    '\t': '\\t',
    '\n': '\\n',
    '\f': '\\f',
    '\r': '\\r',
    '"': '\\"',
    '\\': '\\\\'
  };

  function quoteString(str) {
    escapable.lastIndex = 0;
    return escapable.test(str)
      ? '"' + str.replace(escapable, function (a) {
          var c = meta[a];
          return typeof c === 'string'
            ? c
            : '\\u' + ('0000' + a.charCodeAt(0).toString(16)).slice(-4);
        }) + '"'
      : '"' + str + '"';
  }

  function serializeValue(key, holder) {
    var value = holder[key];
    if (value && typeof value === 'object' && typeof value.toJSON === 'function') {
      value = value.toJSON(key);
    }
    var t = typeof value;
    if (t === 'string') return quoteString(value);
    if (t === 'number') return isFinite(value) ? String(value) : 'null';
    if (t === 'boolean' || value === null) return String(value);
    if (t === 'object') {
      if (!value) return 'null';
      var parts = [];
      if (Object.prototype.toString.apply(value) === '[object Array]') {
        var len = value.length;
        for (var i = 0; i < len; i += 1) {
          parts[i] = serializeValue(i, value) || 'null';
        }
        return parts.length === 0 ? '[]' : '[' + parts.join(',') + ']';
      }
      for (var k in value) {
        if (Object.prototype.hasOwnProperty.call(value, k)) {
          var v = serializeValue(k, value);
          if (v !== undefined) {
            parts.push(quoteString(String(k)) + ':' + v);
          }
        }
      }
      return parts.length === 0 ? '{}' : '{' + parts.join(',') + '}';
    }
    return undefined;
  }

  function parseJsonText(source) {
    var text = String(source);
    var at = 0;
    var ch = ' ';
    var escapeChars = {
      '"': '"',
      '\\': '\\',
      '/': '/',
      b: '\b',
      f: '\f',
      n: '\n',
      r: '\r',
      t: '\t'
    };

    function failParse(m) {
      throw new SyntaxError(m);
    }

    function next(c) {
      if (c && c !== ch) failParse("Expected '" + c + "' instead of '" + ch + "'");
      ch = text.charAt(at);
      at += 1;
      return ch;
    }

    function skipWhite() {
      while (ch && ch <= ' ') next();
    }

    function parseNumber() {
      var str = '';
      if (ch === '-') {
        str = '-';
        next('-');
      }
      while (ch >= '0' && ch <= '9') {
        str += ch;
        next();
      }
      if (ch === '.') {
        str += '.';
        while (next() && ch >= '0' && ch <= '9') str += ch;
      }
      if (ch === 'e' || ch === 'E') {
        str += ch;
        next();
        if (ch === '-' || ch === '+') {
          str += ch;
          next();
        }
        while (ch >= '0' && ch <= '9') {
          str += ch;
          next();
        }
      }
      var num = +str;
      if (!isFinite(num)) failParse('Bad number');
      return num;
    }

    function parseString() {
      var str = '';
      if (ch === '"') {
        while (next()) {
          if (ch === '"') {
            next();
            return str;
          }
          if (ch === '\\') {
            next();
            if (ch === 'u') {
              var uffff = 0;
              for (var i = 0; i < 4; i += 1) {
                var hex = parseInt(next(), 16);
                if (!isFinite(hex)) break;
                uffff = uffff * 16 + hex;
              }
              str += String.fromCharCode(uffff);
            } else if (typeof escapeChars[ch] === 'string') {
              str += escapeChars[ch];
            } else {
              break;
            }
          } else {
            str += ch;
          }
        }
      }
      failParse('Bad string');
    }

    function parseWord() {
      if (ch === 't') { next('t'); next('r'); next('u'); next('e'); return true; }
      if (ch === 'f') { next('f'); next('a'); next('l'); next('s'); next('e'); return false; }
      if (ch === 'n') { next('n'); next('u'); next('l'); next('l'); return null; }
      failParse("Unexpected '" + ch + "'");
    }

    var parseValue;

    function parseArray() {
      var arr = [];
      if (ch === '[') {
        next('[');
        skipWhite();
        if (ch === ']') {
          next(']');
          return arr;
        }
        while (ch) {
          arr.push(parseValue());
          skipWhite();
          if (ch === ']') {
            next(']');
            return arr;
          }
          next(',');
          skipWhite();
        }
      }
      failParse('Bad array');
    }

    function parseObject() {
      var obj = {};
      if (ch === '{') {
        next('{');
        skipWhite();
        if (ch === '}') {
          next('}');
          return obj;
        }
        while (ch) {
          var key = parseString();
          skipWhite();
          next(':');
          obj[key] = parseValue();
          skipWhite();
          if (ch === '}') {
            next('}');
            return obj;
          }
          next(',');
          skipWhite();
        }
      }
      failParse('Bad object');
    }

    parseValue = function () {
      skipWhite();
      if (ch === '{') return parseObject();
      if (ch === '[') return parseArray();
      if (ch === '"') return parseString();
      if (ch === '-') return parseNumber();
      return (ch >= '0' && ch <= '9') ? parseNumber() : parseWord();
    };

    var result = parseValue();
    skipWhite();
    if (ch) failParse('Syntax error');
    return result;
  }

  root.JSON = {
    stringify: function (value) {
      return serializeValue('', { '': value });
    },
    parse: function (text) {
      return parseJsonText(text);
    }
  };
})(this);

