import { app } from 'electron'
import { appendFileSync, mkdirSync, renameSync, statSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'

const MAX_LOG_BYTES = 1024 * 1024

export function logPath(): string {
  return join(app.getPath('userData'), 'logs', 'cascade.log')
}

/** Hide the user's home folder (and so their username) in anything they may share. */
export function redact(text: string): string {
  const home = homedir()
  return home.length > 1 ? text.split(home).join('~') : text
}

function format(value: unknown): string {
  if (value instanceof Error) return value.stack ?? value.message
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function write(level: string, args: unknown[]): void {
  const line = `${new Date().toISOString()} [${level}] ${redact(args.map(format).join(' '))}\n`
  if (!app.isPackaged) process.stdout.write(line)
  try {
    const file = logPath()
    mkdirSync(dirname(file), { recursive: true })
    try {
      if (statSync(file).size > MAX_LOG_BYTES) renameSync(file, `${file}.old`)
    } catch {
      // No log file yet.
    }
    appendFileSync(file, line)
  } catch {
    // Logging must never take the app down (read-only or full disk).
  }
}

/** Same shape electron-updater expects from a logger. */
export const log = {
  info: (...args: unknown[]): void => write('info', args),
  warn: (...args: unknown[]): void => write('warn', args),
  error: (...args: unknown[]): void => write('error', args),
  debug: (): void => {}
}
