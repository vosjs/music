// The browser a render runs in. The build of the browser is part of a render's identity (the same code and
// sounds in another build can differ in the last bits), so a render reports it and a release pins it.
import type { Browser } from 'playwright'

export interface LaunchOptions {
  /** 'chrome': the installed Google Chrome (default). 'chromium': the build Playwright downloaded, which is
   *  the one a version of Playwright pins. Default: $VOS_MUSIC_BROWSER, else 'chrome'. */
  channel?: 'chrome' | 'chromium'
}

export async function launchBrowser(opts: LaunchOptions = {}): Promise<Browser> {
  const channel = opts.channel ?? (process.env.VOS_MUSIC_BROWSER === 'chromium' ? 'chromium' : 'chrome')
  const { chromium } = await import('playwright')
  return chromium.launch({ channel: channel === 'chromium' ? undefined : channel, args: ['--autoplay-policy=no-user-gesture-required'] })
}
