# videosaver-control

Public control files for the VideoSaver Android app (the app reads them without a token).
Edit them on GitHub: open the file → ✏️ → change → **Commit changes**. Phones see a change within about 10 minutes.

| File | Read by | Purpose |
|---|---|---|
| `status.json` | **old Android builds only** (1.2 and earlier) | `{"enabled": false, "message": "..."}` blocks every old Android build and shows the message. |
| `status-v2.json` | Android 1.3 and later | Same format; blocks every new Android build. Normally `{"enabled": true, "message": ""}`. |
| `status-ios.json` | iPhone Shortcuts shortcut (v8+) | Kill switch plus (v9+) update notice. v8 only reads `enabled` and `message`; extra fields are ignored. Normally `enabled` is `true`. |
| `revoked.json` | Android 1.3 and later | `{"revoked": ["ABCDE-FGHJK"]}` locks those phones (device codes from the key generator's list). Remove a code to unlock it again. |

## Block old builds (after 1.3 is out)

Set `status.json` to:

```json
{"enabled": false, "message": "بۇ نەشر توختىتىلدى. ئەپ ئىگىسىدىن يېڭى نەشرىنى ئېلىپ قاچىلاڭ"}
```

1.3+ ignores `status.json`, so new Android builds keep working. The iPhone shortcut v8+ reads `status-ios.json` and also ignores `status.json`.

## Revoke one phone

```json
{"revoked": ["ABCDE-FGHJK", "KLMNP-QRSTV"]}
```

Codes may be written with or without the dash, upper or lower case. The phone locks the next time it is online
(start, resume, or a download). Taking a code out of the list unlocks it again with its old key.

## Updates

Each GitHub release here has `VideoSaver-<version>.apk` and `update.json`
(`versionCode`, `versionName`, `apk`, `sha256`, `notes`). 1.3+ checks
`releases/latest/download/update.json` on start and offers the update.

## Key generator

`keygen/index.html` (served by GitHub Pages) is the owner's activation-key page. The signing key inside is
encrypted with the owner's page password (PBKDF2 2M + AES-GCM); the password is not in this repo.
Since app 1.4 the page makes v2 keys (128 chars) that also carry the content key the app needs; 1.3 keys no longer work in 1.4.

## iPhone shortcut

The public install page is
<https://videosaver-8mu.pages.dev/>
(the signed shortcut is `site/VideoSaver.shortcut`, currently v11).
The old GitHub Pages URL, <https://kutadgubiligkitab.github.io/videosaver-control/ios/>, and the older Worker URL, <https://videosaver.kutadgu-preview.workers.dev/>, both redirect there.

The shortcut still reads `status-ios.json` from this GitHub repo (raw `main`). That file is the source of truth for the kill switch and the update notice. `update_url` in it must stay the public Cloudflare address above.
v8 only uses `enabled` and `message` (and optional `ttwid`).
v9+ also reads:

| Field | Purpose |
|---|---|
| `latest` | Integer version number of the shortcut file that is live on the install page. If the copy on the phone is lower, the shortcut shows an update notice. |
| `update_url` | Optional. Page opened by the «قاچىلاش» button. Defaults to the install page. |
| `update_message` | Optional. The notice text, which you can change for each release without rebuilding the shortcut. If this field is missing or empty, the shortcut shows: `يېڭى نەشرى چىقتى، خاتالىقلار تۈزىتىلدى. يېڭى نەشرىنى قاچىلاڭ.` |

The user can tap «كېيىنچە» and continue saving. If the phone cannot fetch the JSON, the shortcut continues silently.

Older copies of the shortcut (before v8) still read `status.json`.

### Publishing a new iPhone version (example: 11)

1. In the shortcut source, set `@appVer` to `"11"`, then build and sign.
2. Replace `site/VideoSaver.shortcut` and update `site/index.html` (`نەشرى: 11` and the download link `?v=11`). Leave `latest` unchanged for now.
3. Republish with one command (needs `CLOUDFLARE_API_TOKEN`):

```bash
./scripts/publish-ios.sh
```

4. Wait until <https://videosaver-8mu.pages.dev/VideoSaver.shortcut> is the new file (compare size or SHA-256).
5. Only then set `"latest": 11` in `status-ios.json`. You may also change `update_message`. Commit and push this repo.

Do not raise `latest` before the new `.shortcut` file is live on the install page, or people will be sent to install a file that is not there yet. v8 does not show the update notice; anyone still on v8 needs to install v9 once. After that, later versions will notify them.

The install page is a Cloudflare Pages site. `videosaver.pages.dev` is reserved, so the assigned public host is <https://videosaver-8mu.pages.dev/>. Republish with `./scripts/publish-ios.sh` (`wrangler pages deploy`). The older Worker URL, <https://videosaver.kutadgu-preview.workers.dev/>, returns a 301 redirect to the Pages host (including the `.shortcut` path).


## Usage statistics

`stats-worker/` is the Cloudflare Worker `videosaver-stats` (<https://videosaver-stats.kutadgu-preview.workers.dev>), a SQLite Durable Object.
It stores only per-day counters (page visits, downloads, saves, saves per platform and per shortcut version) and a salted hash of a device-derived id (to count unique users).
No IP addresses, video links, names or other personal data are stored.

- `GET /p?e=visit|dl` is sent by the install page (page load and download button).
- `GET /p?e=save&i=<sha256 of device name+model>&p=<platform>&v=<version>` is sent by shortcut v10+ as its last step, after the video is saved.
- Limits: Workers rate limiter per IP (60 / min, the IP is never stored), 600 events / min overall, 100 saves / day per id.
- The owner page is at a secret path (`/s/<key>`, the key is the Worker secret `STATS_KEY`; the full URL is kept in `videosaver-secrets/stats-url.txt`, not in this repo). Days use UTC+3.
- Deploy: `cd stats-worker && npx wrangler@4 deploy`. Secrets: `wrangler secret put STATS_KEY` and `wrangler secret put SALT`.
