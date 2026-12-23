---
'@vosjs/music': patch
---

`vos-music match` finds a patch it used to miss: a search that ends on nothing close starts again, up to three searches in all, fitting the plain tone before any part is added to it, and keeps the nearest. When it still finds none it says that no match was found and how to look again, where it said the sound was out of reach.
