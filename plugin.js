(function () {
  'use strict';

  var PLUGIN_ID = 'lampa-verify-diagnostic-v3';
  var SESSION_ID = 'verify3-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  var LOG_ENDPOINT = 'http://YOUR_COMPUTER_IP:8090/log';
  var FLUSH_INTERVAL = 800;
  var MAX_BATCH_SIZE = 20;
  var MAX_QUEUE_SIZE = 300;
  var MAX_TEXT = 2500;
  var RING_SIZE = 120;
  var SCAN_INTERVAL = 500;

  if (window.__lampaVerifyDiagnosticV3) return;
  window.__lampaVerifyDiagnosticV3 = true;

  LOG_ENDPOINT = resolveEndpoint(LOG_ENDPOINT);

  var queue = [];
  var ring = [];
  var timer = null;
  var scanTimer = null;
  var flushing = false;
  var ownRequest = false;
  var emitting = false;
  var unconfirmedSent = false;
  var original = {};

  var importantWords = /плагин|подтвержд|plugin|plugins|extension|extensions|verify|verified|confirm|trusted|untrusted|official|manifest|signature|blacklist|whitelist|status|cache=true|\.js/i;
  var ignoreStorageKeys = /^(language|platform|ClockInPlayer|BUTTONS_fix|BackButton|screensaver|screensaver_time|torrserver_|terminal_access)/i;
  var pluginUrlPattern = /plugin|extension|\.js|cache=true/i;
  var unconfirmedPattern = /не\s*подтвержд|untrusted|not\s+verified|not\s+confirmed/i;

  function resolveEndpoint(endpoint) {
    if (endpoint && endpoint.indexOf('YOUR_COMPUTER_IP') === -1) return endpoint;

    var src = '';

    try {
      if (document.currentScript && document.currentScript.src) src = document.currentScript.src;
    } catch (e) {}

    try {
      if (!src) {
        var scripts = document.getElementsByTagName('script');
        for (var i = scripts.length - 1; i >= 0; i--) {
          if (scripts[i].src && /plugin(?:-diagnostic)?\.js/i.test(scripts[i].src)) {
            src = scripts[i].src;
            break;
          }
        }
      }
    } catch (e2) {}

    var match = src && src.match(/^(https?:\/\/[^\/]+)/i);
    return match ? match[1] + '/log' : endpoint;
  }

  function trim(value, limit) {
    if (value == null) return value;
    value = String(value);
    limit = limit || MAX_TEXT;
    return value.length > limit ? value.slice(0, limit) + '...<trimmed:' + value.length + '>' : value;
  }

  function stack() {
    try {
      throw new Error('trace');
    } catch (e) {
      return trim(e && e.stack || '');
    }
  }

  function safe(value, limit) {
    if (value == null) return value;
    if (typeof value === 'string') return trim(value, limit);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'function') return '[function ' + (value.name || 'anonymous') + ']';
    if (value && value.nodeType === 1) return nodeInfo(value);

    try {
      return trim((original.jsonStringify || JSON.stringify).call(JSON, value), limit);
    } catch (e) {
      return trim(Object.prototype.toString.call(value), limit);
    }
  }

  function argsSummary(args) {
    var out = [];
    for (var i = 0; i < Math.min(args.length, 5); i++) out.push(safe(args[i], 900));
    return trim(out.join(' | '), 2500);
  }

  function nodeInfo(node) {
    if (!node || node.nodeType !== 1) return null;

    var info = {
      tag: trim(node.tagName),
      id: trim(node.id),
      className: trim(node.className),
      text: '',
      attrs: {}
    };

    try {
      info.text = trim((node.textContent || '').replace(/\s+/g, ' '), 1000);
    } catch (e) {}

    try {
      var attrs = ['src', 'href', 'data-src', 'data-name', 'data-key', 'data-value', 'title', 'aria-label'];
      for (var i = 0; i < attrs.length; i++) {
        if (node.hasAttribute && node.hasAttribute(attrs[i])) info.attrs[attrs[i]] = trim(node.getAttribute(attrs[i]));
      }
    } catch (e2) {}

    return info;
  }

  function pushRing(event) {
    ring.push({
      type: event.type,
      ts: event.ts,
      details: event.details,
      stack: event.stack
    });
    if (ring.length > RING_SIZE) ring.splice(0, ring.length - RING_SIZE);
  }

  function emit(type, details, force) {
    if (emitting) return;

    emitting = true;
    details = details || {};

    try {
      var text = type + ' ' + safe(details, 2500);
      if (!force && !importantWords.test(text)) return;

      var event = {
        plugin: PLUGIN_ID,
        session: SESSION_ID,
        type: type,
        ts: new Date().toISOString(),
        href: trim(window.location && window.location.href),
        userAgent: trim(window.navigator && window.navigator.userAgent),
        details: details,
        stack: stack()
      };

      pushRing(event);
      enqueue(event);
    } finally {
      emitting = false;
    }
  }

  function enqueue(entry) {
    if (ownRequest) return;
    queue.push(entry);
    if (queue.length > MAX_QUEUE_SIZE) queue.splice(0, queue.length - MAX_QUEUE_SIZE);
    if (!timer) timer = setInterval(flush, FLUSH_INTERVAL);
  }

  function flush() {
    if (flushing || !queue.length || !LOG_ENDPOINT || LOG_ENDPOINT.indexOf('YOUR_COMPUTER_IP') !== -1) return;

    flushing = true;
    ownRequest = true;

    var batch = queue.splice(0, MAX_BATCH_SIZE);
    var body = (original.jsonStringify || JSON.stringify).call(JSON, { batch: batch });

    try {
      if (original.fetch) {
        original.fetch.call(window, LOG_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body,
          mode: 'cors',
          cache: 'no-store'
        }).catch(function () {
          postWithXhr(body);
        }).then(function () {
          ownRequest = false;
          flushing = false;
        });
      } else {
        postWithXhr(body);
        ownRequest = false;
        flushing = false;
      }
    } catch (e) {
      postWithXhr(body);
      ownRequest = false;
      flushing = false;
    }
  }

  function postWithXhr(body) {
    if (!original.xhrOpen || !original.xhrSend) return false;

    try {
      var xhr = new XMLHttpRequest();
      original.xhrOpen.call(xhr, 'POST', LOG_ENDPOINT, true);
      xhr.setRequestHeader('Content-Type', 'application/json');
      original.xhrSend.call(xhr, body);
      return true;
    } catch (e) {
      return false;
    }
  }

  function getUrl(input) {
    if (!input) return '';
    if (typeof input === 'string') return input;
    return input.url || input.href || input.src || '';
  }

  function isOwnUrl(url) {
    return !!url && !!LOG_ENDPOINT && String(url).indexOf(LOG_ENDPOINT) === 0;
  }

  function isPluginUrl(url) {
    return !!url && pluginUrlPattern.test(String(url)) && !isOwnUrl(url);
  }

  function patchNetwork() {
    if (window.fetch && !original.fetch) {
      original.fetch = window.fetch;
      window.fetch = function (input, init) {
        var url = getUrl(input);

        if (isPluginUrl(url)) {
          emit('network.fetch.before', {
            url: trim(url),
            method: trim(init && init.method || input && input.method || 'GET')
          }, true);
        }

        var result = original.fetch.apply(this, arguments);

        if (isPluginUrl(url) && result && typeof result.then === 'function') {
          result.then(function (response) {
            emit('network.fetch.response', {
              url: trim(url),
              status: response && response.status,
              ok: response && response.ok
            }, true);
          }).catch(function (error) {
            emit('network.fetch.error', { url: trim(url), error: trim(error && error.message || error) }, true);
          });
        }

        return result;
      };
    }

    if (window.XMLHttpRequest && !original.xhrOpen) {
      original.xhrOpen = XMLHttpRequest.prototype.open;
      original.xhrSend = XMLHttpRequest.prototype.send;

      XMLHttpRequest.prototype.open = function (method, url) {
        this.__verifyDiag = { method: method, url: url };
        return original.xhrOpen.apply(this, arguments);
      };

      XMLHttpRequest.prototype.send = function (body) {
        var xhr = this;
        var data = xhr.__verifyDiag || {};

        if (isPluginUrl(data.url)) {
          emit('network.xhr.before', {
            url: trim(data.url),
            method: trim(data.method),
            body: trim(body, 1000)
          }, true);

          var onDone = function () {
            if (xhr.readyState !== 4) return;

            emit('network.xhr.response', {
              url: trim(data.url),
              status: xhr.status,
              responseText: trim(xhr.responseText, 5000)
            }, true);
          };

          try {
            xhr.addEventListener('readystatechange', onDone);
          } catch (e) {}
        }

        return original.xhrSend.apply(this, arguments);
      };
    }
  }

  function patchStorage() {
    patchLampaStorageLater();
    patchNativeStorage(window.localStorage, 'localStorage');
    patchNativeStorage(window.sessionStorage, 'sessionStorage');
  }

  function patchNativeStorage(storage, label) {
    if (!storage || storage.__verifyDiagV3Patched) return;

    var setItem = storage.setItem;
    var removeItem = storage.removeItem;

    storage.setItem = function (key, value) {
      if (!ignoreStorageKeys.test(String(key)) && importantWords.test(String(key) + ' ' + String(value))) {
        emit(label + '.setItem', { key: trim(key), value: trim(value, 2500) }, true);
      }
      return setItem.apply(this, arguments);
    };

    storage.removeItem = function (key) {
      if (!ignoreStorageKeys.test(String(key)) && importantWords.test(String(key))) {
        emit(label + '.removeItem', { key: trim(key) }, true);
      }
      return removeItem.apply(this, arguments);
    };

    storage.__verifyDiagV3Patched = true;
  }

  function patchConsole() {
    if (!window.console || original.consoleWarn) return;

    original.consoleWarn = console.warn;
    original.consoleError = console.error;

    console.warn = function () {
      var args = argsSummary(arguments);
      if (importantWords.test(args)) emit('console.warn', { args: args }, true);
      return original.consoleWarn.apply(this, arguments);
    };

    console.error = function () {
      var args = argsSummary(arguments);
      if (importantWords.test(args)) emit('console.error', { args: args }, true);
      return original.consoleError.apply(this, arguments);
    };
  }

  function patchDom() {
    if (window.Element && !original.setAttribute) {
      original.setAttribute = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name, value) {
        if (importantWords.test(String(name) + ' ' + String(value) + ' ' + (this.textContent || '') + ' ' + (this.className || ''))) {
          emit('dom.setAttribute', { name: trim(name), value: trim(value), node: nodeInfo(this) }, true);
        }
        return original.setAttribute.apply(this, arguments);
      };
    }

    if (window.Node && !original.appendChild) {
      original.appendChild = Node.prototype.appendChild;
      original.insertBefore = Node.prototype.insertBefore;

      Node.prototype.appendChild = function (node) {
        reportNode('dom.appendChild', node, this);
        return original.appendChild.apply(this, arguments);
      };

      Node.prototype.insertBefore = function (node) {
        reportNode('dom.insertBefore', node, this);
        return original.insertBefore.apply(this, arguments);
      };
    }

    if (window.MutationObserver && document.documentElement) {
      var observer = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          if (mutations[i].type === 'characterData') reportNode('dom.characterData', mutations[i].target, mutations[i].target.parentNode);

          for (var j = 0; j < mutations[i].addedNodes.length; j++) {
            reportNode('dom.mutation.added', mutations[i].addedNodes[j], mutations[i].target);
          }
        }
      });

      observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    }
  }

  function reportNode(type, node, parent) {
    if (!node) return;

    var text = '';
    if (node.nodeType === 3) text = node.nodeValue || '';
    else if (node.nodeType === 1) text = (node.textContent || '') + ' ' + (node.className || '') + ' ' + (node.id || '');

    if (!importantWords.test(text)) return;

    emit(type, {
      text: trim(text.replace(/\s+/g, ' '), 2500),
      node: nodeInfo(node),
      parent: nodeInfo(parent)
    }, true);
  }

  function patchJson() {
    if (!window.JSON || original.jsonParse) return;

    original.jsonParse = JSON.parse;
    original.jsonStringify = JSON.stringify;

    JSON.parse = function (text) {
      if (!emitting && importantWords.test(String(text))) emit('json.parse', { text: trim(text, 3000) }, true);
      return original.jsonParse.apply(this, arguments);
    };

    JSON.stringify = function (value) {
      var result = original.jsonStringify.apply(this, arguments);
      if (!emitting && importantWords.test(result)) emit('json.stringify', { text: trim(result, 3000) }, true);
      return result;
    };
  }

  function patchLampaLater() {
    var attempts = 0;

    function tick() {
      attempts++;

      if (window.Lampa) {
        emit('lampa.ready', { keys: Object.keys(window.Lampa).join(',') }, true);
        patchLampaListener();
        patchLampaStorage();
        patchKnownLampaObjects();
        return;
      }

      if (attempts < 80) setTimeout(tick, 500);
    }

    tick();
  }

  function patchLampaListener() {
    if (!window.Lampa || !Lampa.Listener || Lampa.Listener.__verifyDiagV3Patched) return;

    var send = Lampa.Listener.send;
    if (typeof send !== 'function') return;

    Lampa.Listener.send = function (name, data) {
      var url = data && data.params && data.params.url;
      var text = String(name) + ' ' + safe(data, 4000);

      if (/request_|plugin|extension|verify|confirm|status/i.test(name) || isPluginUrl(url) || importantWords.test(text)) {
        emit('lampa.listener.send', {
          name: trim(name),
          url: trim(url),
          data: trim(safe(data, 5000), 5000)
        }, true);
      }

      return send.apply(this, arguments);
    };

    Lampa.Listener.__verifyDiagV3Patched = true;
  }

  function patchLampaStorageLater() {
    var attempts = 0;

    function tick() {
      attempts++;
      if (window.Lampa && Lampa.Storage) patchLampaStorage();
      else if (attempts < 80) setTimeout(tick, 500);
    }

    tick();
  }

  function patchLampaStorage() {
    if (!window.Lampa || !Lampa.Storage || Lampa.Storage.__verifyDiagV3Patched) return;

    var methods = ['set', 'setValue', 'setObj', 'cache', 'remove'];

    for (var i = 0; i < methods.length; i++) {
      patchObjectMethod(Lampa.Storage, methods[i], 'Lampa.Storage.' + methods[i], function (name, args) {
        var summary = argsSummary(args);
        return !ignoreStorageKeys.test(summary) && importantWords.test(summary);
      });
    }

    Lampa.Storage.__verifyDiagV3Patched = true;
  }

  function patchKnownLampaObjects() {
    var targets = [
      ['Lampa.Plugins', window.Lampa && Lampa.Plugins],
      ['Lampa.Extensions', window.Lampa && Lampa.Extensions],
      ['Lampa.Noty', window.Lampa && Lampa.Noty],
      ['Lampa.Status', window.Lampa && Lampa.Status],
      ['Lampa.Settings', window.Lampa && Lampa.Settings],
      ['Lampa.SettingsApi', window.Lampa && Lampa.SettingsApi],
      ['Lampa.Manifest', window.Lampa && Lampa.Manifest]
    ];

    for (var i = 0; i < targets.length; i++) patchObject(targets[i][1], targets[i][0], 0);
  }

  function patchObject(obj, path, depth) {
    if (!obj || depth > 1 || obj.__verifyDiagV3ObjectPatched) return;

    var keys;
    try {
      keys = Object.keys(obj);
    } catch (e) {
      return;
    }

    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var value;
      var next = path + '.' + key;

      try {
        value = obj[key];
      } catch (e2) {
        continue;
      }

      if (typeof value === 'function') {
        patchObjectMethod(obj, key, next, function (name, args) {
          return importantWords.test(name + ' ' + argsSummary(args));
        });
      } else if (value && typeof value === 'object' && importantWords.test(next)) {
        patchObject(value, next, depth + 1);
      }
    }

    obj.__verifyDiagV3ObjectPatched = true;
  }

  function patchObjectMethod(obj, key, label, predicate) {
    if (!obj || typeof obj[key] !== 'function' || obj[key].__verifyDiagV3Patched) return;

    var fn = obj[key];

    obj[key] = function () {
      var shouldLog = true;
      try {
        shouldLog = !predicate || predicate(label, arguments);
      } catch (e) {}

      if (shouldLog) emit('lampa.call.before', { name: label, args: argsSummary(arguments) }, true);

      try {
        var result = fn.apply(this, arguments);
        if (shouldLog) emit('lampa.call.after', { name: label, result: safe(result, 2000) }, true);
        return result;
      } catch (error) {
        emit('lampa.call.error', { name: label, error: trim(error && error.message || error) }, true);
        throw error;
      }
    };

    obj[key].__verifyDiagV3Patched = true;
  }

  function scanBodyForStatus() {
    if (unconfirmedSent || !document.body) return;

    var text = '';
    try {
      text = document.body.innerText || document.body.textContent || '';
    } catch (e) {}

    if (!unconfirmedPattern.test(text)) return;

    unconfirmedSent = true;

    emit('unconfirmed.detected', {
      bodyText: trim(text.replace(/\s+/g, ' '), 6000),
      dom: collectInterestingDom(),
      recentEvents: ring.slice()
    }, true);

    flush();
  }

  function collectInterestingDom() {
    var result = [];
    var nodes;

    try {
      nodes = document.querySelectorAll('[class], [id], div, span, li');
    } catch (e) {
      return result;
    }

    for (var i = 0; i < nodes.length && result.length < 40; i++) {
      var text = '';
      try {
        text = nodes[i].innerText || nodes[i].textContent || '';
      } catch (e2) {}

      if (importantWords.test(text + ' ' + (nodes[i].className || '') + ' ' + (nodes[i].id || ''))) {
        result.push(nodeInfo(nodes[i]));
      }
    }

    return result;
  }

  function init() {
    patchNetwork();
    patchStorage();
    patchConsole();
    patchDom();
    patchJson();
    patchLampaLater();

    scanTimer = setInterval(scanBodyForStatus, SCAN_INTERVAL);

    window.LampaVerifyDiagnostic = {
      version: 'v3',
      session: SESSION_ID,
      endpoint: LOG_ENDPOINT,
      queue: queue,
      ring: ring,
      flush: flush,
      scan: scanBodyForStatus,
      emit: function (type, details) { emit(type || 'manual', details || {}, true); flush(); }
    };

    emit('diagnostic.started', { version: 'v3', session: SESSION_ID, endpoint: LOG_ENDPOINT }, true);
  }

  function wait() {
    if (document.documentElement) init();
    else setTimeout(wait, 100);
  }

  wait();
})();
