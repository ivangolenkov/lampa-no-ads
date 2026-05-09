(function () {
  'use strict';

  var PLUGIN_ID = 'lampa-no-ads';

  if (window.__lampaNoAdsPlugin) return;
  window.__lampaNoAdsPlugin = true;

  var state = {
    blockedScripts: 0,
    blockedRequests: 0,
    removedVastBlocks: 0
  };

  var original = {};

  function log(message, data) {
    if (!window.console || !console.log) return;
    if (typeof data === 'undefined') console.log('[' + PLUGIN_ID + '] ' + message);
    else console.log('[' + PLUGIN_ID + '] ' + message, data);
  }

  function asString(value) {
    return value == null ? '' : String(value);
  }

  function isVastScript(url) {
    url = asString(url);
    return /\/vender\/vast\/vast\.js(?:\?|#|$)/i.test(url) || /\/vendor\/vast\/vast\.js(?:\?|#|$)/i.test(url);
  }

  function isVastRequest(url) {
    url = asString(url);

    return /\/api\/ad\/vast(?:\?|#|$)/i.test(url) ||
      /\/api\/ad\/stat\?/i.test(url) ||
      /\/api\/metric\/stat\?[^#]*method=ad_manager_get/i.test(url) ||
      /ads\.betweendigital\.com\/adv/i.test(url) ||
      /ads\.betweendigital\.com\/video/i.test(url) ||
      /ads\.betweendigital\.com\/empty/i.test(url) ||
      /lbs-[^/]+\.ads\.betweendigital\.com\//i.test(url) ||
      /intcdn\d+\.ads\.betweendigital\.com\//i.test(url) ||
      /vh-adfox-converted/i.test(url) ||
      /yandex\.ru\/adfox/i.test(url) ||
      /pixels\.getshop\.tv\/ctvh\/impression/i.test(url);
  }

  function isVastNode(node) {
    if (!node || node.nodeType !== 1) return false;

    try {
      if (node.matches && node.matches('.ad-video-block__vast, .ad-video-block__vast *')) return true;
      if (node.classList && node.classList.contains('ad-video-block__vast')) return true;
    } catch (e) {}

    return false;
  }

  function blockScriptNode(node) {
    if (!node || node.nodeType !== 1 || String(node.tagName).toUpperCase() !== 'SCRIPT') return false;

    var src = '';

    try {
      src = node.src || node.getAttribute('src') || '';
    } catch (e) {}

    if (!isVastScript(src)) return false;

    state.blockedScripts++;

    try {
      node.type = 'javascript/blocked';
      node.removeAttribute('src');
      node.text = '';
    } catch (e2) {}

    log('blocked VAST script', src);
    return true;
  }

  function removeVastBlock(node) {
    if (!isVastNode(node)) return false;

    var block = node;

    try {
      if (node.matches && !node.matches('.ad-video-block__vast') && node.closest) {
        block = node.closest('.ad-video-block__vast') || node;
      }
    } catch (e) {}

    try {
      var videos = block.getElementsByTagName ? block.getElementsByTagName('video') : [];
      for (var i = 0; i < videos.length; i++) {
        try {
          videos[i].pause();
          videos[i].removeAttribute('src');
          videos[i].load();
        } catch (e2) {}
      }

      if (block.parentNode) block.parentNode.removeChild(block);
      state.removedVastBlocks++;
      log('removed VAST block');
      return true;
    } catch (e3) {
      return false;
    }
  }

  function emptyVastResponse() {
    return '<?xml version="1.0" encoding="UTF-8"?><VAST version="3.0"></VAST>';
  }

  function blockRequest(url) {
    if (!isVastRequest(url)) return false;

    state.blockedRequests++;
    log('blocked VAST request', url);
    return true;
  }

  function patchFetch() {
    if (!window.fetch || original.fetch) return;

    original.fetch = window.fetch;

    window.fetch = function (input) {
      var url = typeof input === 'string' ? input : input && input.url;

      if (blockRequest(url)) {
        return Promise.resolve(new Response(emptyVastResponse(), {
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
      this.__lampaNoAdsMethod = method;
      this.__lampaNoAdsUrl = url;

      if (isVastRequest(url)) {
        this.__lampaNoAdsBlocked = true;
        arguments[1] = 'data:application/xml;charset=utf-8,' + encodeURIComponent(emptyVastResponse());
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
      if (String(this.tagName).toUpperCase() === 'SCRIPT' && /^src$/i.test(name) && isVastScript(value)) {
        state.blockedScripts++;
        log('blocked VAST script attribute', value);
        return original.setAttribute.call(this, 'data-blocked-src', value);
      }

      return original.setAttribute.apply(this, arguments);
    };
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
        if (isVastScript(value)) {
          state.blockedScripts++;
          log('blocked VAST script src', value);
          try {
            original.setAttribute.call(this, 'data-blocked-src', value);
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
        if (isVastRequest(value) || isVastNode(this)) {
          blockRequest(value);
          removeVastBlock(this);
          return;
        }

        return descriptor.set.call(this, value);
      }
    });
  }

  function findDescriptor(proto, property) {
    while (proto) {
      var descriptor = Object.getOwnPropertyDescriptor(proto, property);
      if (descriptor) return descriptor;
      proto = Object.getPrototypeOf(proto);
    }

    return null;
  }

  function patchNodeInsertion() {
    if (!window.Node || original.appendChild) return;

    original.appendChild = Node.prototype.appendChild;
    original.insertBefore = Node.prototype.insertBefore;

    Node.prototype.appendChild = function (node) {
      if (blockScriptNode(node)) return node;
      if (removeVastBlock(node)) return node;
      return original.appendChild.apply(this, arguments);
    };

    Node.prototype.insertBefore = function (node) {
      if (blockScriptNode(node)) return node;
      if (removeVastBlock(node)) return node;
      return original.insertBefore.apply(this, arguments);
    };
  }

  function observeVastBlocks() {
    if (!window.MutationObserver || !document.documentElement) return;

    var observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        for (var j = 0; j < mutations[i].addedNodes.length; j++) {
          removeVastBlock(mutations[i].addedNodes[j]);
        }
      }
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  function init() {
    patchFetch();
    patchXhr();
    patchSetAttribute();
    patchScriptSrc();
    patchMediaSrc();
    patchNodeInsertion();
    observeVastBlocks();

    window.LampaNoAds = {
      state: state,
      isVastScript: isVastScript,
      isVastRequest: isVastRequest
    };

    log('targeted VAST blocker started');
  }

  function waitForDom() {
    if (document.documentElement) init();
    else setTimeout(waitForDom, 100);
  }

  waitForDom();
})();
