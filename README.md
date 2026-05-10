# lampa-no-ads

Two-plugin setup for Lampa:

- diagnostic plugin: observes why Lampa marks plugins as `Плагин не подтвержден`;
- blocker plugin: targeted VAST pre-roll blocker.

## Start Server

```sh
node server.js
```

Use your computer IP instead of `192.168.31.57` in the examples below.

## Add Plugins In Lampa

Add the diagnostic plugin first:

```text
http://192.168.31.57:8090/plugin-diagnostic.js?v=verify3
```

Then add the blocker plugin:

```text
http://192.168.31.57:8090/plugin-blocker.js?v=block1
```

`/plugin.js` is kept as an alias for the diagnostic plugin.

## Diagnostic Logs

For a clean run, clear both JSONL files before reproducing:

```sh
curl -X POST http://192.168.31.57:8090/reset-logs
```

Plugin-side events:

```text
logs/lampa-no-ads.jsonl
```

Server-side requests, including all plugin downloads:

```text
logs/server-requests.jsonl
```

Useful checks:

```sh
wc -l logs/lampa-no-ads.jsonl logs/server-requests.jsonl
```

```sh
node -e "const fs=require('fs');for(const l of fs.readFileSync('logs/server-requests.jsonl','utf8').trim().split('\n')){const x=JSON.parse(l);if(x.url&&x.url.includes('.js'))console.log(x.receivedAt,x.remoteAddress,x.extra&&x.extra.file,x.headers['user-agent'],x.url)}"
```

```sh
node -e "const fs=require('fs');for(const l of fs.readFileSync('logs/lampa-no-ads.jsonl','utf8').trim().split('\n')){const x=JSON.parse(l).entry;console.log(x.ts,x.type,JSON.stringify(x.details).slice(0,300))}"
```

## Blocker Scope

The blocker targets only the VAST pre-roll chain previously observed in logs:

```text
/vender/vast/vast.js
/api/ad/vast
/api/ad/stat
ads.betweendigital.com
intcdn*.ads.betweendigital.com
yandex.ru/adfox
pixels.getshop.tv/ctvh/impression
.ad-video-block__vast
```

It does not scan or hide regular Lampa UI, settings, icons, buttons, or the main player video.

Runtime state:

```js
window.LampaNoAds.state
window.LampaVerifyDiagnostic.session
window.LampaVerifyDiagnostic.ring
window.LampaVerifyDiagnostic.queue
window.LampaVerifyDiagnostic.flush()
```

## Workflow

1. Start `server.js`.
2. Clear logs with `/reset-logs`.
3. Add or refresh `plugin-diagnostic.js?v=verify3` in Lampa.
4. Add or refresh `plugin-blocker.js?v=block1` in Lampa.
5. Reproduce the `Плагин не подтвержден` state.
6. Inspect both log files.

If the blocker works first and later becomes unconfirmed, the diagnostic plugin should capture the moment Lampa changes plugin state or calls the verification path. The `unconfirmed.detected` event includes the last important events from `window.LampaVerifyDiagnostic.ring`.
