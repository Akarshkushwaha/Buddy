import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  app,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  Menu,
  type MenuItemConstructorOptions,
  screen,
} from 'electron'
import type { Events } from '@shared/api'
import { gradeAt } from '@shared/grade'
import { toClock } from '@shared/time'
import icon from '../../../resources/icon.ico?asset'
import { showing } from './env'
import { openWeb } from './web'

type Page = 'index' | 'buddy'

/** The town takes a lot of memory, so it is thrown away when nobody has looked at it for this long. */
const FORGET_AFTER = 10 * 60_000

const devServer = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const file = (page: Page) => join(__dirname, `../renderer/${page}.html`)
const pageUrls = (['index', 'buddy'] as const).map((page) => pathToFileURL(file(page)).href.toLowerCase())

let town: BrowserWindow | null = null
let quitting = false
app.on('before-quit', () => {
  quitting = true
})

/** True for the pages that ship with Buddy; only they may call the main process or use the microphone. */
export function isOurPage(address: string): boolean {
  const url = URL.parse(address)
  if (!url) return false
  if (devServer) return url.origin === new URL(devServer).origin
  url.hash = ''
  url.search = ''
  return pageUrls.includes(url.href.toLowerCase())
}

export const webPreferences: BrowserWindowConstructorOptions['webPreferences'] = {
  preload: join(__dirname, '../preload/index.js'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  // A window that is never shown draws nothing, and tests need pictures of it.
  offscreen: !showing,
}

export async function loadPage(window: BrowserWindow, page: Page, hash = ''): Promise<void> {
  if (devServer) await window.loadURL(`${devServer}/${page}.html#${hash}`)
  else await window.loadFile(file(page), { hash })
}

/** Nothing but our own page may run in the window, and it comes back when it crashes. */
export function keepInside(window: BrowserWindow, page: Page): void {
  const contents = window.webContents
  contents.on('will-frame-navigate', (event) => {
    if (!isOurPage(event.url)) event.preventDefault()
    if (event.isMainFrame) openLink(event.url)
  })
  contents.setWindowOpenHandler(({ url }) => {
    openLink(url)
    return { action: 'deny' }
  })
  contents.on('render-process-gone', (_, { reason }) => {
    if (quitting || reason === 'clean-exit') return
    console.error(`The ${page} window stopped (${reason}). Loading it again.`)
    setTimeout(() => {
      if (!window.isDestroyed()) loadPage(window, page).catch((error: unknown) => console.error(`The ${page} window could not be loaded:`, error))
    }, 1000)
  })
}

function openLink(url: string): void {
  if (/^https?:/i.test(url) && !isOurPage(url)) void openWeb(url)
}

function addEditMenu(window: BrowserWindow): void {
  const contents = window.webContents
  contents.on('context-menu', (_, { isEditable, selectionText, misspelledWord, dictionarySuggestions }) => {
    const corrections = isEditable && misspelledWord ? dictionarySuggestions.slice(0, 4) : []
    const items: MenuItemConstructorOptions[] = [
      ...corrections.map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) })),
      ...(corrections.length > 0 ? [{ type: 'separator' as const }] : []),
      ...(isEditable ? [{ role: 'cut' as const }] : []),
      ...(isEditable || selectionText.trim() ? [{ role: 'copy' as const }] : []),
      ...(isEditable ? [{ role: 'paste' as const }, { role: 'selectAll' as const }] : []),
    ]
    if (items.length > 0 && showing) Menu.buildFromTemplate(items).popup({ window })
  })
}

export function send<E extends keyof Events>(window: BrowserWindow, event: E, payload: Events[E]): void {
  if (!window.isDestroyed()) window.webContents.send(event, payload)
}

export function broadcast<E extends keyof Events>(event: E, payload: Events[E]): void {
  for (const window of BrowserWindow.getAllWindows()) send(window, event, payload)
}

/** Until the page has said what fits its sky. */
function firstColors(): { sky: string; ink: string } {
  const [hour = 12, minute = 0] = toClock(Date.now()).split(':').map(Number)
  const { skyTop, lamps } = gradeAt(hour + minute / 60)
  return { sky: skyTop, ink: lamps > 0.5 ? '#fff0da' : '#2a1830' }
}

function createTown(place: string): BrowserWindow {
  const { sky, ink } = firstColors()
  const { workArea } = screen.getPrimaryDisplay()
  const window = new BrowserWindow({
    name: 'town',
    windowStatePersistence: true,
    show: false,
    width: Math.min(1240, workArea.width - 40),
    height: Math.min(780, workArea.height - 24),
    minWidth: 960,
    minHeight: 600,
    title: "Buddy's town",
    icon,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: ink, height: 36 },
    backgroundColor: sky,
    webPreferences,
  })
  let forget: NodeJS.Timeout | undefined
  let forgetting = false
  window.on('close', (event) => {
    if (quitting || forgetting) return
    event.preventDefault()
    window.hide()
  })
  window.on('hide', () => {
    forget = setTimeout(() => {
      forgetting = true
      // Closed rather than destroyed, so that the page can save words typed last.
      window.close()
    }, FORGET_AFTER)
  })
  window.on('show', () => clearTimeout(forget))
  window.on('closed', () => {
    clearTimeout(forget)
    town = null
  })
  keepInside(window, 'index')
  addEditMenu(window)
  loadPage(window, 'index', place).catch((error: unknown) => console.error('The town could not be loaded:', error))
  return window
}

/** Shows the town, at the given place when there is one. */
export function openTown(to?: Events['navigate']): void {
  if (!town) town = createTown(to ? `${to.view}${to.id ? `/${to.id}` : ''}` : '')
  else if (to) send(town, 'navigate', to)
  if (!showing) return
  if (town.isMinimized()) town.restore()
  town.show()
  town.focus()
}

export const townWindow = (): BrowserWindow | null => town

export const townInFront = (): boolean => town !== null && town.isVisible() && town.isFocused()

/** The three window buttons take the colour of the page's ink, which changes with the hour. */
export function colorWindowButtons(color: string): void {
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('A colour looks like #2a1830.')
  town?.setTitleBarOverlay({ symbolColor: color })
}
