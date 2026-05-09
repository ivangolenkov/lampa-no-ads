# lampa-no-ads

Targeted Lampa plugin that blocks the VAST pre-roll ad chain observed on webOS/Tizen.

The plugin is a single `plugin.js` file without a build step.

## What It Blocks

- VAST loader script:

```text
/vender/vast/vast.js
```

- VAST/ad requests:

```text
/api/ad/vast
/api/ad/stat
ads.betweendigital.com/adv
ads.betweendigital.com/video
intcdn*.ads.betweendigital.com
yandex.ru/adfox
pixels.getshop.tv/ctvh/impression
```

- Only the exact VAST video container:

```text
.ad-video-block__vast
```

It does not scan or hide regular Lampa UI elements, icons, settings, buttons, or player controls.

## Run Locally

Start the server:

```sh
node server.js
```

Use your computer IP in Lampa:

```text
http://192.168.31.57:8090/plugin.js?v=3
```

Change `192.168.31.57` to your real IP.

The `?v=3` part helps bypass Lampa/TV cache.

## Debug

The plugin logs key actions with the `[lampa-no-ads]` prefix.

Runtime state:

```js
window.LampaNoAds.state
```

Expected counters:

- `blockedScripts`: VAST script was prevented from loading.
- `blockedRequests`: VAST/ad requests were intercepted.
- `removedVastBlocks`: fallback removed `.ad-video-block__vast`.

## Notes

The previous diagnostic mode showed this pre-roll chain:

```text
https://yumata.github.io/lampa//vender/vast/vast.js
http://kurwa-bober.ninja/api/ad/vast
https://ads.betweendigital.com/adv?...ad_place_type=prerol...
https://intcdn1.ads.betweendigital.com/...mp4
```

This version targets that chain directly instead of using broad DOM filtering.
