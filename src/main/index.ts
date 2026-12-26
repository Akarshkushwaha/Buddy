import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import electronUpdater from 'electron-updater'
import { app, dialog, ipcMain, Menu, nativeTheme, type OpenDialogOptions, powerMonitor, safeStorage, session, shell } from 'electron'
import { failed, started } from './errors'
import type { ProviderId, VoiceClip } from '@shared/types'
import { aiStatus, saveKey, say, sendChat, takeDown, transcribe } from './ai'
import { changed, onChanged } from './bus'
import type { Events } from '@shared/api'
import { useComputer } from './computer'
import { closeDb, openDb } from './db'
import { addDictation, firstTime } from './db/history'
import { getProject } from './db/projects'
import { getKey, getSettings, useCipher } from './db/settings'
import { type Companion, createCompanion } from './desktop/companion'
import { computer } from './desktop/computer'
import { testing } from './desktop/env'
import { every, stopAll } from './desktop/every'
import { applyHotkeys, hotkeyStatus, onEscape, suspendHotkeys } from './desktop/hotkeys'
import { virtualKey } from './desktop/keys'
import { notify } from './desktop/notify'
import { copyText, pasteText } from './desktop/paste'
import { type Notice, startScheduler } from './desktop/scheduler'
import { startTray } from './desktop/tray'
import { createUpdates, type Updater } from './desktop/update'
import { startWatcher } from './desktop/watcher'
import { openWeb } from './desktop/web'
import { foreground, isKeyDown } from './desktop/win32'
import { broadcast, colorWindowButtons, isOurPage, openTown, send, townWindow } from './desktop/windows'
import { createConversation, startEngine } from './voice'
import { createSpeaker } from './voice/speaker'
import { answer, dataHandlers, type DesktopCall, type Handlers } from './handlers'

const KEYS: Record<ProviderId, string> = {
  sarvam: 'SARVAM_API_KEY',
  groq: 'GROQ_API_KEY',
  gemini: 'GEMINI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
}
/** Without a key press or mouse movement for this long, nobody is there. */
const IDLE_SECONDS = 120
const SILENT_CLIP = 1500

/** False too when the screen is locked or the computer is about to sleep. */
const present = () => testing || powerMonitor.getSystemIdleState(IDLE_SECONDS) === 'active'
const met = () => getSettings().onboarded

let companion: Companion
/** Where a double click on him leads after he has reminded the user of something. */
let subject: Notice['open'] | undefined

type VoiceEvent = 'voiceMic' | 'voiceClip' | 'voiceHush'

/** One window has the microphone and the speaker: the town during the first meeting, and his own from then on. */
const voiceWindow = () => (met() ? companion.window() : townWindow())
/** So that a change of windows is noticed. */
let wasMet = false

function toVoiceWindow<E extends VoiceEvent>(event: E, payload: Events[E]): void {
  // Tests neither listen nor make a sound. What he says there counts as played after a moment.
  if (testing) {
    const clip = event === 'voiceClip' ? (payload as VoiceClip) : null
    if (clip?.last) setTimeout(() => conversation.played(clip.turn), SILENT_CLIP)
    return
  }
  const window = voiceWindow()
  if (window) send(window, event, payload)
}

const engine = startEngine()
const speak = createSpeaker({
  voice: () => {
    const { voice } = getSettings()
    return voice === 'sarvam' && !getKey('sarvam') ? 'buddy' : voice
  },
  sarvam: say,
  own: engine.speak,
})
const conversation = createConversation({
  engine,
  speak,
  show: (state) => {
    companion.show(state)
    const town = townWindow()
    if (town) send(town, 'buddy', state)
  },
  send: toVoiceWindow,
  onEscape,
  unavailable: () => (aiStatus().speech ? null : 'I need a Sarvam or Groq key to understand you. You can add one in Settings.'),
  settings: getSettings,
  transcribe,
  chat: sendChat,
  sleep: () => companion.nap(),
  hide: () => companion.hide(),
  dictation: {
    foreground,
    isKeyDown,
    takeDown,
    save: addDictation,
    paste: pasteText,
    copy: copyText,
  },
})
const busy = () => conversation.state().activity !== 'idle'

/** He says it himself when he is there, at a good moment. Otherwise Windows shows it. */
function tellUser(notice: Notice): void {
  if (!companion.around()) return notify(notice)
  companion.atAGoodMoment(() => {
    subject = notice.open
    conversation.say(notice.says)
  })
}

function visitTown(to: Events['navigate'] | undefined = subject): void {
  subject = undefined
  openTown(to)
  const town = townWindow()?.getBounds()
  if (town) companion.enterTown({ x: town.x + town.width / 2, y: town.y + town.height / 2 })
}

/** Only the installed app has something to update. A test brings its own page with releases. */
function updater(): Updater | null {
  const releases = process.env.BUDDY_UPDATES
  if (!app.isPackaged || (testing && !releases)) return null
  const { autoUpdater } = electronUpdater
  if (testing && releases) autoUpdater.setFeedURL({ provider: 'generic', url: releases })
  return autoUpdater
}

const updates = createUpdates({
  version: app.getVersion(),
  updater: updater(),
  changed: () => changed('update'),
  every,
  found: (version) => {
    if (!met() || !firstTime(`update:${version}`)) return
    tellUser({
      title: 'There is a new Buddy',
      body: `Version ${version} is ready. Update in Settings or from the tray.`,
      says: 'There is a new version of me. You can update me in Settings, with one click.',
      open: { view: 'settings' },
    })
  },
})

/** During development keys may sit in .env.local; the app itself only uses the encrypted store. */
function importKeys(): void {
  const file = join(app.getAppPath(), '.env.local')
  // Tests must not spend the developer's AI quota.
  if (testing || app.isPackaged || !existsSync(file)) return
  const env = parseEnv(readFileSync(file, 'utf8'))
  for (const [provider, name] of Object.entries(KEYS) as [ProviderId, string][]) {
    if (env[name] && !getKey(provider)) saveKey(provider, env[name])
  }
}

function limitPermissions(): void {
  // Copy buttons need clipboard-sanitized-write; it can only put text or a picture on the clipboard.
  session.defaultSession.setPermissionRequestHandler((_, permission, decide, details) => {
    const microphone =
      permission === 'media' && 'mediaTypes' in details && !!details.mediaTypes?.every((type) => type === 'audio')
    decide((microphone || permission === 'clipboard-sanitized-write') && isOurPage(details.requestingUrl))
  })
  session.defaultSession.setPermissionCheckHandler((contents, permission, _, details) => {
    const microphone = permission === 'media' && details.mediaType !== 'video'
    return (microphone || permission === 'clipboard-sanitized-write') && !!contents && isOurPage(contents.getURL())
  })
}

async function openFolder(id: number): Promise<void> {
  const { repoPath } = getProject(id)
  if (!repoPath) throw new Error('This project has no folder yet.')
  if (!existsSync(repoPath)) throw new Error(`The folder ${repoPath} no longer exists.`)
  if (testing) return
  const problem = await shell.openPath(repoPath)
  if (problem) throw new Error(problem)
}

async function pickFolder(): Promise<string | null> {
  if (testing) return null
  const owner = townWindow()
  const options: OpenDialogOptions = { properties: ['openDirectory'] }
  const { filePaths } = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options))
  return filePaths[0] ?? null
}

const desktopHandlers: Handlers<DesktopCall> = {
  'buddy.state': () => {
    // A page that asks this has just been loaded, and does not know yet that he may be listening for his name.
    if (conversation.micOpen()) toVoiceWindow('voiceMic', true)
    return companion.state()
  },
  'buddy.listen': () => conversation.listen(),
  'buddy.tell': (text) => conversation.tell(text),
  'buddy.answer': (yes) => conversation.answer(yes),
  'buddy.stop': () => conversation.stop(),
  'buddy.touchable': (on) => companion.touch(on),
  'buddy.carry': () => companion.carry(),
  'buddy.drop': () => companion.drop(),
  'buddy.type': (on) => companion.type(on),
  'buddy.say': (text) => {
    if (met()) throw new Error('He only says this at the first meeting.')
    conversation.stop()
    conversation.say(text.slice(0, 300))
  },
  // Without a sound from him, the page reads the text with the Windows voice.
  'speech.speak': speak,
  'buddy.menu': () => companion.menu(),
  'buddy.pose': () => companion.pose(),
  'buddy.bubble': (on) => companion.bubble(on),
  'voice.hear': conversation.hear,
  'voice.micFailed': conversation.micFailed,
  'voice.played': conversation.played,
  'town.open': visitTown,
  'dictation.toggle': conversation.dictation.toggle,
  'projects.openFolder': openFolder,
  'update.status': updates.status,
  'update.look': updates.look,
  // It takes minutes, and the page follows it through the status.
  'update.install': () => void updates.install(),
  'app.hotkeys': hotkeyStatus,
  'app.recordingKeys': suspendHotkeys,
  'app.pickFolder': pickFolder,
  'app.openExternal': openWeb,
  'app.windowButtons': colorWindowButtons,
}

const handlers: Handlers = { ...dataHandlers, ...desktopHandlers }

function applySettings(): void {
  const settings = getSettings()
  nativeTheme.themeSource = settings.theme
  applyHotkeys(settings, {
    dictate: (keys) => conversation.dictation.press(virtualKey(keys)),
    talk: () => conversation.listen(),
    capture: () => companion.type(true),
    open: () => visitTown(),
  })
  conversation.refresh()
  if (settings.onboarded !== wasMet) {
    wasMet = settings.onboarded
    const town = townWindow()
    if (wasMet && town && !testing) {
      // His voice and ears move over to his own window, whatever he was just saying.
      send(town, 'voiceHush', null)
      send(town, 'voiceMic', false)
    }
    conversation.stop()
    if (conversation.micOpen()) toVoiceWindow('voiceMic', true)
  }
  // In development this would start a bare Electron at login.
  if (app.isPackaged && !testing) app.setLoginItemSettings({ openAtLogin: settings.openAtLogin })
}

/** A test that is stopped halfway cannot close the app any more, and nobody would see that it is still running. */
function quitWithTest(): void {
  setInterval(() => {
    try {
      process.kill(process.ppid, 0)
    } catch {
      app.exit()
    }
  }, 1000)
}

async function start(): Promise<void> {
  if (testing) quitWithTest()
  await app.whenReady()
  openDb(join(app.getPath('userData'), 'buddy.db'))
  if (safeStorage.isEncryptionAvailable()) {
    useCipher({
      encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
      decrypt: (text) => safeStorage.decryptString(Buffer.from(text, 'base64')),
    })
  }
  importKeys()
  nativeTheme.themeSource = getSettings().theme
  // Its shortcuts would reload the window or open developer tools. Development keeps them.
  if (app.isPackaged) Menu.setApplicationMenu(null)
  limitPermissions()

  ipcMain.handle('call', (event, name: string, args: unknown[]) => {
    const frame = event.senderFrame
    if (!frame || frame.parent || !isOurPage(frame.url)) throw new Error('Only Buddy itself can make this call.')
    return answer(handlers, name, args)
  })
  onChanged((topics) => {
    broadcast('changed', topics)
    if (topics.includes('settings')) applySettings()
  })

  companion = createCompanion({
    listen: () => conversation.listen(),
    dictate: () => conversation.dictation.toggle(),
    openTown: visitTown,
    napping: conversation.pause,
    met,
  })
  await companion.load()
  applySettings()
  startScheduler({ notify: tellUser, present, busy })
  if (!testing) {
    useComputer(computer)
    startWatcher({ look: foreground, present })
    startTray({
      talk: () => conversation.listen(),
      type: () => companion.type(true),
      dictate: () => conversation.dictation.toggle(),
      open: () => visitTown(),
      showOrHide: () => companion.showOrHide(),
      newVersion: () => (updates.status().state === 'found' ? updates.status().next : null),
      update: () => void updates.install(),
    })
  }
  app.on('second-instance', () => visitTown())
  // The first meeting happens in the town's window. After that he is simply there.
  if (!met()) openTown()
}

app.setName('Buddy')
// Without a matching id Windows shows notifications under Electron's name, or not at all.
app.setAppUserModelId(app.isPackaged ? 'app.buddy.desktop' : process.execPath)
const data = process.env.BUDDY_DATA_DIR ? resolve(process.env.BUDDY_DATA_DIR) : join(app.getPath('appData'), 'Buddy')
mkdirSync(data, { recursive: true })
app.setPath('userData', data)

if (app.requestSingleInstanceLock()) {
  app.on('will-quit', () => {
    stopAll()
    closeDb()
  })
  start().then(started, failed)
} else {
  app.quit()
}
