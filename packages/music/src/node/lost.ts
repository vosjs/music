// A render whose page the browser dropped. Chromium now and then closes a page while many render side by side
// (seen with six and more long renders at once), with the browser itself still up and no reason given. A render is
// deterministic, so the same one run again in a new page gives the same audio: it is run again, not reported.

/** the page went away under the render: not an error of the piece, whose own message comes from inside the page */
export const pageLost = (e: unknown): boolean => /Target (page, context or browser has been|closed)|Page crashed|page has been closed/i.test((e as Error)?.message ?? '')

/** runs `job`, and again while it loses its page and `alive()` says the browser is still there: `tries` runs in all */
export async function keepPage<T>(job: () => Promise<T>, alive: () => boolean, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await job() } catch (e) { if (i >= tries || !pageLost(e) || !alive()) throw e }
  }
}
