// The browser a render runs in. The build of the browser is part of a render's identity (the same code and
// sounds in another build can differ in the last bits), so a render reports it and a release pins it.
//
// The default is Playwright's own Chromium and not the installed Google Chrome, because the installed one is
// also the person's: while a render runs in it (and after, when a render that was killed leaves it behind), a
// Mac can hand it the links they open from other apps, and a headless browser shows none of them.
import type { Browser } from 'playwright'

export type BrowserChannel = 'chromium' | 'chrome'

export interface LaunchOptions {
  /** 'chromium': the build Playwright downloaded, which is the one a version of Playwright pins. 'chrome': the
   *  installed Google Chrome. One that is named is the one used, or the launch fails. Default:
   *  $VOS_MUSIC_BROWSER, else Chromium, and Chrome only where that build is not installed. */
  channel?: BrowserChannel
}

const ARGS = ['--autoplay-policy=no-user-gesture-required']

/** the browser is not on this machine, as Playwright says it for its own build and for Chrome */
export const isMissingBrowser = (e: unknown): boolean =>
  /Executable doesn't exist|distribution 'chrome' is not found/i.test(e instanceof Error ? e.message : String(e))

const named = (): BrowserChannel | undefined => {
  const v = process.env.VOS_MUSIC_BROWSER
  return v === 'chrome' || v === 'chromium' ? v : undefined
}

let warned = false
const warnOnce = () => {
  if (warned) return
  warned = true
  process.emitWarning('Rendering in the installed Google Chrome: the Chromium of this version of Playwright is not installed. While a render runs in Chrome, links you open from other apps can go to it and not to your own window. `npx playwright install chromium` installs the other; VOS_MUSIC_BROWSER=chrome keeps Chrome and says nothing.')
}

/** Which browser to launch, given a way to launch one: the one asked for, else Chromium, else Chrome. */
export async function chooseBrowser<T>(
  launch: (channel: BrowserChannel) => Promise<T>,
  asked: BrowserChannel | undefined = named(),
  onFallback: () => void = warnOnce,
): Promise<T> {
  if (asked) return launch(asked)
  try {
    return await launch('chromium')
  } catch (missing) {
    if (!isMissingBrowser(missing)) throw missing
    const chrome = await launch('chrome').catch((e: unknown) => { throw isMissingBrowser(e) ? missing : e })
    onFallback()
    return chrome
  }
}

export async function launchBrowser(opts: LaunchOptions = {}): Promise<Browser> {
  const { chromium } = await import('playwright')
  return chooseBrowser(
    (channel) => chromium.launch({ channel: channel === 'chromium' ? undefined : channel, args: ARGS }),
    opts.channel ?? named(),
  )
}
