/**
 * OpenGeo CEP Host Bridge Adapter (CSInterface compatible)
 * Licensed under the MIT License (see repository LICENSE).
 * Lightweight CEP 11+ / CEP 12+ wrapper over window.__adobe_cep__ and window.cep.
 */

var SystemPath = {
  USER_DATA: 'userData',
  COMMON_FILES: 'commonFiles',
  MY_DOCUMENTS: 'myDocuments',
  APPLICATION: 'application',
  EXTENSION: 'extension',
  HOST_APPLICATION: 'hostApplication',
  TEMP: 'TEMP'
};

var CSInterface = (function () {
  function CSInterface() {
    this._createEvent('com.adobe.csxs.evalScript');
  }

  CSInterface.prototype.evalScript = function (script, callback) {
    if (typeof callback === 'function') {
      this._evalScriptWithCallback(script, callback);
    } else {
      this._evalScript(script);
    }
  };

  CSInterface.prototype._evalScript = function (script) {
    try {
      if (window.__adobe_cep__) {
        return window.__adobe_cep__.evalScript(script);
      }
      return 'error: window.__adobe_cep__ not available';
    } catch (e) {
      return 'error: ' + e.message;
    }
  };

  CSInterface.prototype._evalScriptWithCallback = function (script, callback) {
    try {
      if (window.__adobe_cep__) {
        window.__adobe_cep__.evalScript(script, callback);
      } else {
        callback('error: window.__adobe_cep__ not available');
      }
    } catch (e) {
      callback('error: ' + e.message);
    }
  };

  CSInterface.prototype.getSystemPath = function (pathType) {
    try {
      if (window.__adobe_cep__) {
        var sysPath = window.__adobe_cep__.getSystemPath(pathType);
        if (sysPath) return sysPath;
      }
    } catch (e) {}
    if (pathType === SystemPath.TEMP || pathType === 'TEMP') {
      var userData = this.getSystemPath(SystemPath.USER_DATA);
      if (userData) return userData;
      try {
        if (typeof require !== 'undefined') {
          var osMod = require('os');
          if (osMod && typeof osMod.tmpdir === 'function') return osMod.tmpdir();
        }
      } catch (_osErr) {}
      return '/tmp';
    }
    return '';
  };

  CSInterface.prototype.openURLInDefaultBrowser = function (url) {
    if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return -1;
    try {
      if (window.cep && window.cep.util && typeof window.cep.util.openURLInDefaultBrowser === 'function') {
        return window.cep.util.openURLInDefaultBrowser(url);
      }
    } catch (e) {}
    return -1;
  };

  CSInterface.prototype._createEvent = function (type) {
    try {
      var event = new CSEvent(type, 'APPLICATION');
      event.extensionId = 'com.opengeo.map.panel';
      this._event = event;
    } catch (e) {}
  };

  CSInterface.prototype.getExtensions = function () {
    try {
      return JSON.parse(window.__adobe_cep__.getExtensions());
    } catch (e) {
      return [];
    }
  };

  CSInterface.prototype.getHostEnvironment = function () {
    try {
      return JSON.parse(window.__adobe_cep__.getHostEnvironment());
    } catch (e) {
      return null;
    }
  };

  return CSInterface;
})();

var CSEvent = function (type, scope) {
  this.type = type;
  this.scope = scope;
};
