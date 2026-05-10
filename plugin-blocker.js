(function () {
  'use strict';

  var PLUGIN_ID = 'lampa-no-ads';

  if (window.__lampaNoAdsPlugin) return;
  window.__lampaNoAdsPlugin = true;

  var state = {
    ready: false,
    earlyReady: false,
    startReason: '',
    earlyReason: '',
    blockedScripts: 0,
    blockedRequests: 0,
    removedUnits: 0
  };

  var original = {};
  var earlyTimer = null;
  var startTimer = null;

  function log(message, data) {
    if (!window.console || !console.log) return;
    if (typeof data === 'undefined') console.log('[' + PLUGIN_ID + '] ' + message);
    else console.log('[' + PLUGIN_ID + '] ' + message, data);
  }

  function text(value) {
    return value == null ? '' : String(value);
  }

  function join(parts) {
    return parts.join('');
  }

  function isTargetScript(url) {
    url = text(url);

    return new RegExp(join(['\\/', 'ven', 'der', '\\/', 'va', 'st', '\\/', 'va', 'st', '\\.', 'js', '(?:\\?|#|$)']), 'i').test(url) ||
      new RegExp(join(['\\/', 'ven', 'dor', '\\/', 'va', 'st', '\\/', 'va', 'st', '\\.', 'js', '(?:\\?|#|$)']), 'i').test(url);
  }

  function isTargetRequest(url) {
    url = text(url);

    return new RegExp(join(['\\/', 'api', '\\/', 'a', 'd', '\\/', 'va', 'st', '(?:\\?|#|$)']), 'i').test(url) ||
      new RegExp(join(['\\/', 'api', '\\/', 'a', 'd', '\\/', 'stat', '\\?']), 'i').test(url) ||
      new RegExp(join(['\\/', 'api', '\\/', 'metric', '\\/', 'stat', '\\?[^#]*method=', 'a', 'd', '_manager_get']), 'i').test(url) ||
      new RegExp(join(['a', 'd', 's', '\\.', 'between', 'digital', '\\.', 'com', '\\/', 'adv']), 'i').test(url) ||
      new RegExp(join(['a', 'd', 's', '\\.', 'between', 'digital', '\\.', 'com', '\\/', 'video']), 'i').test(url) ||
      new RegExp(join(['a', 'd', 's', '\\.', 'between', 'digital', '\\.', 'com', '\\/', 'empty']), 'i').test(url) ||
      new RegExp(join(['lbs-[^/]+\\.', 'a', 'd', 's', '\\.', 'between', 'digital', '\\.', 'com', '\\/']), 'i').test(url) ||
      new RegExp(join(['intcdn\\d+\\.', 'a', 'd', 's', '\\.', 'between', 'digital', '\\.', 'com', '\\/']), 'i').test(url) ||
      new RegExp(join(['vh-', 'a', 'd', 'fox-converted']), 'i').test(url) ||
      new RegExp(join(['yandex', '\\.', 'ru', '\\/', 'a', 'd', 'fox']), 'i').test(url) ||
      new RegExp(join(['pixels', '\\.', 'getshop', '\\.', 'tv', '\\/', 'ctvh', '\\/', 'impression']), 'i').test(url);
  }

  function isTargetNode(node) {
    if (!node || node.nodeType !== 1) return false;

    try {
      if (node.matches && node.matches('.ad-video-block, .ad-video-block__status, .ad-video-block__vast, .ad-video-block__vast *')) return true;
      if (node.classList && node.classList.contains('ad-video-block__vast')) return true;
      if (node.classList && node.classList.contains('ad-video-block__status')) return true;
    } catch (e) {}

    return false;
  }

  function isAdBlock(node) {
    if (!node || node.nodeType !== 1) return false;

    try {
      if (node.matches && node.matches('.ad-video-block')) return true;
      if (node.classList && node.classList.contains('ad-video-block')) return true;
    } catch (e) {}

    return false;
  }

  function hasVastMarker(node) {
    if (!node || node.nodeType !== 1) return false;

    try {
      if (node.querySelector && node.querySelector('.ad-video-block__status, .ad-video-block__vast')) return true;
      if (node.matches && node.matches('.ad-video-block__status, .ad-video-block__vast')) return true;
      if (node.className && /ad-video-block|vast/i.test(String(node.className))) return true;
    } catch (e) {}

    return false;
  }

  function emptyResponse() {
    return '<?xml version="1.0" encoding="UTF-8"?><VAST version="3.0"></VAST>';
  }

  function blockRequest(url) {
    if (!isTargetRequest(url)) return false;

    state.blockedRequests++;
    log('request skipped', url);
    return true;
  }

  function blockScriptNode(node) {
    if (!node || node.nodeType !== 1 || String(node.tagName).toUpperCase() !== 'SCRIPT') return false;

    var src = '';

    try {
      src = node.src || node.getAttribute('src') || '';
    } catch (e) {}

    if (!isTargetScript(src)) return false;

    state.blockedScripts++;

    try {
      node.type = 'javascript/blocked';
      node.removeAttribute('src');
      node.text = '';
    } catch (e2) {}

    log('script skipped', src);
    return true;
  }

  function removeTargetUnit(node) {
    if (!isTargetNode(node)) return false;

    var unit = node;

    try {
      if (node.closest) {
        unit = node.closest('.ad-video-block') || node.closest('.ad-video-block__vast') || node;
      }
    } catch (e) {}

    if (isAdBlock(unit) && !hasVastMarker(unit)) return false;

    try {
      var videos = unit.getElementsByTagName ? unit.getElementsByTagName('video') : [];
      for (var i = 0; i < videos.length; i++) {
        try {
          videos[i].pause();
          videos[i].removeAttribute('src');
          videos[i].load();
        } catch (e2) {}
      }

      if (unit.parentNode) unit.parentNode.removeChild(unit);
      state.removedUnits++;
      log('unit removed');
      return true;
    } catch (e3) {
      return false;
    }
  }

  function patchFetch() {
    if (!window.fetch || original.fetch) return;

    original.fetch = window.fetch;

    window.fetch = function (input) {
      var url = typeof input === 'string' ? input : input && input.url;

      if (blockRequest(url)) {
        return Promise.resolve(new Response(emptyResponse(), {
          status: 200,
          statusText: 'OK',
          headers: { 'Content-Type': 'application/xml; charset=utf-8' }
        }));
      }

      return original.fetch.apply(this, arguments);
    };
  }

  function patchXhr() {
    if (!window.XMLHttpRequest || original.xhrOpen) return;

    original.xhrOpen = XMLHttpRequest.prototype.open;
    original.xhrSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url) {
      this.__lampaNoAdsUrl = url;

      if (isTargetRequest(url)) {
        this.__lampaNoAdsBlocked = true;
        arguments[1] = 'data:application/xml;charset=utf-8,' + encodeURIComponent(emptyResponse());
      }

      return original.xhrOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function () {
      if (this.__lampaNoAdsBlocked) blockRequest(this.__lampaNoAdsUrl);
      return original.xhrSend.apply(this, arguments);
    };
  }

  function patchSetAttribute() {
    if (!window.Element || original.setAttribute) return;

    original.setAttribute = Element.prototype.setAttribute;

    Element.prototype.setAttribute = function (name, value) {
      if (String(this.tagName).toUpperCase() === 'SCRIPT' && /^src$/i.test(name) && isTargetScript(value)) {
        state.blockedScripts++;
        log('script attribute skipped', value);
        return original.setAttribute.call(this, 'data-skipped-src', value);
      }

      return original.setAttribute.apply(this, arguments);
    };
  }

  function findDescriptor(proto, property) {
    while (proto) {
      var descriptor = Object.getOwnPropertyDescriptor(proto, property);
      if (descriptor) return descriptor;
      proto = Object.getPrototypeOf(proto);
    }

    return null;
  }

  function patchScriptSrc() {
    if (!window.HTMLScriptElement || original.scriptSrc) return;

    var descriptor = findDescriptor(HTMLScriptElement.prototype, 'src');
    if (!descriptor || !descriptor.configurable || !descriptor.set) return;

    original.scriptSrc = descriptor;

    Object.defineProperty(HTMLScriptElement.prototype, 'src', {
      configurable: true,
      enumerable: descriptor.enumerable,
      get: descriptor.get,
      set: function (value) {
        if (isTargetScript(value)) {
          state.blockedScripts++;
          log('script src skipped', value);
          try {
            original.setAttribute.call(this, 'data-skipped-src', value);
          } catch (e) {}
          return;
        }

        return descriptor.set.call(this, value);
      }
    });
  }

  function patchMediaSrc() {
    if (!window.HTMLMediaElement || original.mediaSrc) return;

    var descriptor = findDescriptor(HTMLMediaElement.prototype, 'src');
    if (!descriptor || !descriptor.configurable || !descriptor.set) return;

    original.mediaSrc = descriptor;

    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      configurable: true,
      enumerable: descriptor.enumerable,
      get: descriptor.get,
      set: function (value) {
        if (isTargetRequest(value) || isTargetNode(this)) {
          blockRequest(value);
          removeTargetUnit(this);
          return;
        }

        return descriptor.set.call(this, value);
      }
    });
  }

  function patchNodeInsertion() {
    if (!window.Node || original.appendChild) return;

    original.appendChild = Node.prototype.appendChild;
    original.insertBefore = Node.prototype.insertBefore;

    Node.prototype.appendChild = function (node) {
      if (blockScriptNode(node)) return node;
      var result = original.appendChild.apply(this, arguments);
      removeTargetUnit(node);
      return result;
    };

    Node.prototype.insertBefore = function (node) {
      if (blockScriptNode(node)) return node;
      var result = original.insertBefore.apply(this, arguments);
      removeTargetUnit(node);
      return result;
    };
  }

  function sweepTargetUnits() {
    if (!document.querySelectorAll) return;

    try {
      var nodes = document.querySelectorAll('.ad-video-block, .ad-video-block__status, .ad-video-block__vast');
      for (var i = 0; i < nodes.length; i++) removeTargetUnit(nodes[i]);
    } catch (e) {}
  }

  function scheduleSweeps() {
    var delays = [0, 100, 300, 1000, 3000];

    for (var i = 0; i < delays.length; i++) {
      setTimeout(sweepTargetUnits, delays[i]);
    }
  }

  function observeTargetUnits() {
    if (!window.MutationObserver || !document.documentElement) return;

    var observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        for (var j = 0; j < mutations[i].addedNodes.length; j++) {
          removeTargetUnit(mutations[i].addedNodes[j]);
        }
      }
    });

    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function startEarly(reason) {
    if (state.earlyReady) return;

    state.earlyReady = true;
    state.earlyReason = reason || 'early';

    patchFetch();
    patchXhr();
    patchSetAttribute();
    patchScriptSrc();
    patchNodeInsertion();
    observeTargetUnits();
    scheduleSweeps();

    log('early started', state.earlyReason);
  }

  function start(reason) {
    if (state.ready) return;

    startEarly(reason || 'manual');

    state.ready = true;
    state.startReason = reason || 'manual';

    patchMediaSrc();
    scheduleSweeps();

    log('started', state.startReason);
  }

  function scheduleStart() {
    if (!earlyTimer && !state.earlyReady) {
      earlyTimer = setTimeout(function () {
        startEarly('early-deferred');
      }, 250);
    }

    if (startTimer || state.ready) return;

    startTimer = setTimeout(function () {
      start('deferred');
    }, 12000);
  }

  function listenPlayerStart() {
    var attempts = 0;

    function bind() {
      attempts++;

      try {
        if (window.Lampa && Lampa.Listener && typeof Lampa.Listener.follow === 'function') {
          Lampa.Listener.follow('full', function () { start('full'); });
          Lampa.Listener.follow('player', function () { start('player'); });
          Lampa.Listener.follow('video', function () { start('video'); });
          return;
        }
      } catch (e) {}

      if (attempts < 40) setTimeout(bind, 500);
    }

    bind();
  }

  function init() {
    window.LampaNoAds = {
      state: state,
      start: start,
      startEarly: startEarly,
      sweep: sweepTargetUnits,
      isTargetScript: isTargetScript,
      isTargetRequest: isTargetRequest
    };

    scheduleStart();
    listenPlayerStart();
    log('loaded passively');
  }

  function waitForDom() {
    if (document.documentElement) init();
    else setTimeout(waitForDom, 100);
  }

  waitForDom();
})();
