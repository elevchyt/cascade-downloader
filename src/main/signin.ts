import { app } from 'electron'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { log } from './logger'

export interface SignInState {
  /** Browser whose YouTube sign-in may be used, or null when turned off. */
  browser: string | null
  available: { id: string; label: string }[]
}

const home = homedir()
const config = join(home, '.config')

// Same locations yt-dlp reads. On Windows, Chrome-based browsers lock their
// cookies to the browser itself, so only Firefox works there.
const BROWSERS: { id: string; label: string; roots: string[] }[] =
  process.platform === 'win32'
    ? [
        {
          id: 'firefox',
          label: 'Firefox',
          roots: [join(process.env.APPDATA ?? home, 'Mozilla', 'Firefox', 'Profiles')]
        }
      ]
    : [
        {
          id: 'firefox',
          label: 'Firefox',
          roots: [
            join(home, '.mozilla/firefox'),
            join(config, 'mozilla/firefox'),
            join(home, '.var/app/org.mozilla.firefox/.mozilla/firefox'),
            join(home, 'snap/firefox/common/.mozilla/firefox')
          ]
        },
        { id: 'chrome', label: 'Google Chrome', roots: [join(config, 'google-chrome')] },
        { id: 'chromium', label: 'Chromium', roots: [join(config, 'chromium')] },
        { id: 'brave', label: 'Brave', roots: [join(config, 'BraveSoftware/Brave-Browser')] },
        { id: 'edge', label: 'Microsoft Edge', roots: [join(config, 'microsoft-edge')] },
        { id: 'opera', label: 'Opera', roots: [join(config, 'opera')] },
        { id: 'vivaldi', label: 'Vivaldi', roots: [join(config, 'vivaldi')] }
      ]

const COOKIE_FILES = ['cookies.sqlite', 'Cookies', join('Network', 'Cookies')]

/** A config folder alone is not enough: the browser must have been used. */
function hasCookies(root: string): boolean {
  try {
    return ['.', ...readdirSync(root)].some((profile) =>
      COOKIE_FILES.some((file) => existsSync(join(root, profile, file)))
    )
  } catch {
    return false
  }
}

const settingsPath = (): string => join(app.getPath('userData'), 'settings.json')

function readBrowser(): string | null {
  try {
    const id = JSON.parse(readFileSync(settingsPath(), 'utf8')).signInBrowser
    return BROWSERS.some((b) => b.id === id) ? id : null
  } catch {
    return null
  }
}

let browser: string | null | undefined

export function signInBrowser(): string | null {
  if (browser === undefined) browser = readBrowser()
  return browser
}

export function getSignIn(): SignInState {
  return {
    browser: signInBrowser(),
    available: BROWSERS.filter((b) => b.roots.some(hasCookies)).map(({ id, label }) => ({
      id,
      label
    }))
  }
}

export function setSignInBrowser(id: string | null): SignInState {
  if (id !== null && !BROWSERS.some((b) => b.id === id)) throw new Error(`Unknown browser: ${id}`)
  writeFileSync(settingsPath(), JSON.stringify({ signInBrowser: id }))
  browser = id
  log.info(`YouTube sign-in: ${id ?? 'off'}`)
  return getSignIn()
}
