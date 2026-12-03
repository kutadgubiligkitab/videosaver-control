# videosaver-control

Public control files for the VideoSaver Android app (the app reads them without a token).
Edit them on GitHub: open the file → ✏️ → change → **Commit changes**. Phones see a change within about 10 minutes.

| File | Read by | Purpose |
|---|---|---|
| `status.json` | **old Android builds only** (1.2 and earlier) | `{"enabled": false, "message": "..."}` blocks every old Android build and shows the message. |
| `status-v2.json` | Android 1.3 and later | Same format; blocks every new Android build. Normally `{"enabled": true, "message": ""}`. |
| `status-ios.json` | iPhone Shortcuts shortcut (v8+) | Same format; blocks the iPhone shortcut. Normally `{"enabled": true, "message": ""}`. |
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

The signed shortcut (`ios/VideoSaver.shortcut`, v8+) is installed from
<https://kutadgubiligkitab.github.io/videosaver-control/ios/>.
It reads `status-ios.json`. Older copies of the shortcut still read `status.json`.

