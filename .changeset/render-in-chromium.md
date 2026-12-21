---
'@vosjs/music': minor
---

A render runs in the Chromium that `npx playwright install chromium` downloads, and in the installed Google Chrome only where that build is missing (it says so). Rendering in your own Chrome meant a Mac could send it the links you open from other apps, where a headless browser shows none of them. `VOS_MUSIC_BROWSER=chrome` still asks for Chrome, and `--pinned` still refuses anything but Chromium.
