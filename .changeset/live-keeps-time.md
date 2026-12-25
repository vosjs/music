---
'@vosjs/music': minor
---

A piece played live keeps its notes in time in a tab nobody is looking at. A browser runs a hidden page's timers once a second, and the player built its notes a fifth of a second ahead on such a timer, so most of them were late or dropped. The audio thread now tells the player when to build. When the page's thread is held up, the player builds further ahead until it is on time again. A round of a loop that has finished is let go once it is silent, instead of always after twelve seconds.
