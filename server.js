'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');

var HOST = process.env.HOST || '0.0.0.0';
var PORT = Number(process.env.PORT || 8090);
var LOG_DIR = path.join(__dirname, 'logs');
var LOG_FILE = path.join(LOG_DIR, 'lampa-no-ads.jsonl');
var REQUEST_LOG_FILE = path.join(LOG_DIR, 'server-requests.jsonl');
var MAX_BODY_SIZE = 5 * 1024 * 1024;

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
}

function send(res, status, body) {
  res.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(body || {}));
}

function appendEntries(entries, req) {
  ensureLogDir();

  var now = new Date().toISOString();
  var remote = req.socket && req.socket.remoteAddress || '';
  var lines = [];

  for (var i = 0; i < entries.length; i++) {
    lines.push(JSON.stringify({
      receivedAt: now,
      remoteAddress: remote,
      entry: entries[i]
    }));
  }

  fs.appendFileSync(LOG_FILE, lines.join('\n') + '\n');
}

function appendRequest(req, extra) {
  ensureLogDir();

  var entry = {
    receivedAt: new Date().toISOString(),
    remoteAddress: req.socket && req.socket.remoteAddress || '',
    method: req.method,
    url: req.url,
    headers: req.headers,
    extra: extra || null
  };

  fs.appendFileSync(REQUEST_LOG_FILE, JSON.stringify(entry) + '\n');
}

function resetLogs(req, res) {
  ensureLogDir();
  fs.writeFileSync(LOG_FILE, '');
  fs.writeFileSync(REQUEST_LOG_FILE, '');
  appendRequest(req, { type: 'logs-reset' });
  send(res, 200, { ok: true, logFile: LOG_FILE, requestLogFile: REQUEST_LOG_FILE });
}

function normalizePayload(body) {
  var data = JSON.parse(body || '{}');

  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.batch)) return data.batch;
  if (data && typeof data === 'object') return [data];

  return [];
}

function handleLog(req, res) {
  var chunks = [];
  var size = 0;

  req.on('data', function (chunk) {
    size += chunk.length;
    if (size > MAX_BODY_SIZE) {
      send(res, 413, { ok: false, error: 'body too large' });
      req.destroy();
      return;
    }

    chunks.push(chunk);
  });

  req.on('end', function () {
    try {
      var body = Buffer.concat(chunks).toString('utf8');
      var entries = normalizePayload(body);

      appendEntries(entries, req);
      send(res, 200, { ok: true, count: entries.length, file: LOG_FILE });
      console.log(new Date().toISOString() + ' wrote ' + entries.length + ' entries');
    } catch (e) {
      send(res, 400, { ok: false, error: e.message });
    }
  });
}

function handlePlugin(req, res, filename) {
  var file = path.join(__dirname, filename);

  fs.readFile(file, 'utf8', function (err, content) {
    if (err) {
      send(res, 404, { ok: false, error: filename + ' not found' });
      return;
    }

    var requestHost = req.headers.host || ('localhost:' + PORT);
    var endpoint = 'http://' + requestHost + '/log';
    content = content.replace("var LOG_ENDPOINT = 'http://YOUR_COMPUTER_IP:8090/log';", "var LOG_ENDPOINT = '" + endpoint + "';");
    appendRequest(req, { type: 'plugin-served', file: filename, endpoint: endpoint, bytes: Buffer.byteLength(content, 'utf8') });

    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(content);
  });
}

var server = http.createServer(function (req, res) {
  var pathname = (req.url || '').split('?')[0];

  if (!(req.method === 'GET' && pathname === '/plugin.js')) {
    appendRequest(req, { type: 'request' });
  }

  if (req.method === 'OPTIONS') {
    send(res, 204, {});
    return;
  }

  if (req.method === 'GET' && (pathname === '/' || pathname === '/health')) {
    send(res, 200, { ok: true, logFile: LOG_FILE });
    return;
  }

  if ((req.method === 'POST' || req.method === 'GET') && pathname === '/reset-logs') {
    resetLogs(req, res);
    return;
  }

  if (req.method === 'GET' && pathname === '/plugin.js') {
    handlePlugin(req, res, 'plugin.js');
    return;
  }

  if (req.method === 'GET' && pathname === '/plugin-diagnostic.js') {
    handlePlugin(req, res, 'plugin.js');
    return;
  }

  if (req.method === 'GET' && pathname === '/plugin-blocker.js') {
    handlePlugin(req, res, 'plugin-blocker.js');
    return;
  }

  if (req.method === 'POST' && pathname === '/log') {
    handleLog(req, res);
    return;
  }

  send(res, 404, { ok: false, error: 'not found' });
});

ensureLogDir();
server.listen(PORT, HOST, function () {
  console.log('Lampa diagnostic log server listening on http://' + HOST + ':' + PORT);
  console.log('Plugin URL: http://YOUR_COMPUTER_IP:' + PORT + '/plugin.js');
  console.log('Log endpoint is injected automatically into /plugin.js');
  console.log('Writing logs to ' + LOG_FILE);
});
