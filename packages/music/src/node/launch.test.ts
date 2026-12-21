import { afterEach, describe, expect, test, vi } from 'vitest'
import { chooseBrowser, isMissingBrowser, type BrowserChannel } from './launch.ts'

const NO_CHROMIUM = "browserType.launch: Executable doesn't exist at /ms-playwright/chromium/headless_shell"
const NO_CHROME = "browserType.launch: Chromium distribution 'chrome' is not found at /opt/google/chrome/chrome"

/** a machine: what launching each browser answers, and what was tried in what order */
function machine(fails: Partial<Record<BrowserChannel, string>> = {}) {
  const tried: BrowserChannel[] = []
  const launch = async (channel: BrowserChannel) => {
    tried.push(channel)
    const message = fails[channel]
    if (message) throw new Error(message)
    return channel
  }
  return { launch, tried }
}

afterEach(() => { vi.unstubAllEnvs() })

describe('the browser a render runs in', () => {
  test('is Chromium, with the installed Chrome never started', async () => {
    vi.stubEnv('VOS_MUSIC_BROWSER', '')
    const m = machine(), fell = vi.fn()
    expect(await chooseBrowser(m.launch, undefined, fell)).toBe('chromium')
    expect(m.tried).toEqual(['chromium'])
    expect(fell).not.toHaveBeenCalled()
  })

  test('is Chrome, and says so, where Chromium is not installed', async () => {
    vi.stubEnv('VOS_MUSIC_BROWSER', '')
    const m = machine({ chromium: NO_CHROMIUM }), fell = vi.fn()
    expect(await chooseBrowser(m.launch, undefined, fell)).toBe('chrome')
    expect(fell).toHaveBeenCalledTimes(1)
  })

  test('is the one that was named, with no other tried in its place', async () => {
    const pinned = machine({ chromium: NO_CHROMIUM })
    await expect(chooseBrowser(pinned.launch, 'chromium')).rejects.toThrow("Executable doesn't exist")
    expect(pinned.tried).toEqual(['chromium'])
    vi.stubEnv('VOS_MUSIC_BROWSER', 'chrome')
    const chrome = machine()
    expect(await chooseBrowser(chrome.launch)).toBe('chrome')
    expect(chrome.tried).toEqual(['chrome'])
  })

  test('is never Chrome because Chromium failed for another reason', async () => {
    vi.stubEnv('VOS_MUSIC_BROWSER', '')
    const m = machine({ chromium: 'browserType.launch: Target page, context or browser has been closed' })
    await expect(chooseBrowser(m.launch)).rejects.toThrow('has been closed')
    expect(m.tried).toEqual(['chromium'])
  })

  test('with neither installed, the error is the one that says what to install', async () => {
    vi.stubEnv('VOS_MUSIC_BROWSER', '')
    const m = machine({ chromium: NO_CHROMIUM, chrome: NO_CHROME }), fell = vi.fn()
    const e = await chooseBrowser(m.launch, undefined, fell).catch((x: unknown) => x)
    expect(isMissingBrowser(e)).toBe(true)
    expect((e as Error).message).toBe(NO_CHROMIUM)
    expect(fell).not.toHaveBeenCalled()
  })
})
