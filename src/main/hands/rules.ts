import { namedByUser } from '../ai/words'
import { isPrivate } from '../desktop/watcher'
import { showKeys } from './keys'
import { isLogin, isPayment, labelOf, words } from './secrets'
import type { Control, Look } from './types'

// What Buddy may do in other apps. The AI proposes, this decides, from what Windows says about the control.
// Text in a window can talk the AI into anything, so nothing here listens to the AI's reasons.

export type Step =
  | { do: 'click'; control: Control }
  /** A spot in the picture where no control is known. */
  | { do: 'clickSpot'; x: number; y: number; what: string }
  | { do: 'type'; control: Control; text: string; replace: boolean }
  | { do: 'keys'; keys: string[] }
  | { do: 'scroll'; control: Control | null; down: boolean }
  | { do: 'openApp'; name: string }
  | { do: 'openWebsite'; url: URL }
  | { do: 'wait' }

export type Verdict = { may: 'go' } | { may: 'ask'; question: string } | { may: 'never'; why: string }

interface Case {
  step: Step
  look: Look
  /** The user's own words. */
  said: string
  /** What Buddy has typed for this request so far. */
  typed: string[]
  /** Buddy copied what is on the clipboard now. Otherwise it is the user's, and may be a password. */
  copied: boolean
}

const GO: Verdict = { may: 'go' }
const never = (why: string): Verdict => ({ may: 'never', why })
const ask = (question: string): Verdict => ({ may: 'ask', question })

// ── Reading the window ───────────────────────────────────────────────────

/** Names in windows are not ours: one line, no quotation marks, not too long. */
const quote = (text: string, length = 80): string => {
  const line = text.replace(/\s+/g, ' ').replace(/["“”]/g, "'").trim()
  return `"${line.length > length ? `${line.slice(0, length)}…` : line}"`
}

export const pageOf = ({ controls }: Look): URL | null => {
  const page = controls.find(isPage)
  return page ? new URL(page.value!) : null
}

/** A browser's window title also names its other tabs and the user's profile. */
const titleOf = (look: Look) => look.controls.find(isPage)?.name || look.window.title

const FIELDS = new Set(['edit', 'combobox', 'document', 'spinner'])
const isPage = ({ role, value }: Control) => role === 'document' && value !== null && URL.canParse(value)
/** Rich text boxes on web pages sometimes call themselves a group, but they do have a value. */
export const isField = (control: Control): boolean =>
  !control.readOnly &&
  !isPage(control) &&
  (FIELDS.has(control.role) || (['group', 'custom', 'other'].includes(control.role) && control.value !== null))

const focusedIn = ({ controls }: Look) => controls.findLast((control) => control.focused)

const place = ({ window }: Look) => window.app ?? 'this window'

// ── Windows he stays out of ──────────────────────────────────────────────

const VAULTS = words(
  '1password', 'bitwarden', 'keepass(?:xc|dx)?', 'lastpass', 'dashlane', 'nordpass', 'proton ?pass', 'enpass', 'roboform', 'keeper',
  'password ?manager', 'credential ?manager',
)
const VAULT_PAGES = /^(?:passwords\.google\.com|(?:vault|my|pass)\.[\w.-]*(?:bitwarden|1password|lastpass|proton|dashlane)\.)|(?:bitwarden|1password|lastpass|dashlane|nordpass)\./
const MONEY_PAGES =
  /bank|paypal|venmo|revolut|(?:^|\.)wise\.|monzo|stripe\.com$|coinbase|binance|kraken|metamask|zerodha|groww|upstox|paytm|phonepe|hdfc|icici|(?:^|\.)sbi\.|kotak|schwab|fidelity|robinhood/
const MONEY_TITLE = words('(?:net|online|internet|mobile|personal|corporate) ?banking', 'paypal', 'phonepe', 'paytm', 'coinbase', 'binance')
const WINDOWS_ASKS = /^(?:consent|credentialuibroker|logonui|lockapp|securityhealthhost)\.exe$/

/** Why Buddy does not even look at a window, or null when he may. */
export function offLimits({ window, controls }: Pick<Look, 'window' | 'controls'>): string | null {
  if (WINDOWS_ASKS.test(window.program) || /^Credential Dialog/.test(window.className)) {
    return 'Windows is asking for your permission or password. That one is yours to answer.'
  }
  if (isPrivate(window.title)) return 'That is a private window, so I keep out of it.'
  const page = pageOf({ window, controls } as Look)
  const name = `${window.app ?? ''} ${window.program.replace(/\.exe$/, '')}`
  if (VAULTS.test(name) || (page && (VAULT_PAGES.test(page.hostname) || /password/.test(`${page.protocol}${page.host}${page.pathname}`)))) {
    return 'I keep out of password managers.'
  }
  const money = page?.hostname ? MONEY_PAGES.test(page.hostname) || MONEY_TITLE.test(window.title) : /bank/i.test(name) || MONEY_TITLE.test(name)
  return money ? 'I keep out of banking and money apps.' : null
}

// ── What a press may lead to ─────────────────────────────────────────────

const SENDS = words(
  'send', 'post', 'publish', 'tweet', 'submit', 'reply', 'comment', 'forward', 'share', 'invite', 'email', 'call', 'dial', 'broadcast',
  'senden', 'absenden', 'veröffentlichen', 'teilen', 'enviar', 'publicar', 'compartir', 'envoyer', 'publier', 'partager', 'invia', 'भेजें', 'भेजो',
)
const COSTS = words(
  'buy', 'pay', 'purchase', '(?<!sort |reading |tab )order(?! by)', 'check ?out', 'subscribe', 'donate', 'book', 'reserve', 'bid', 'rent',
  'transfer', 'withdraw', 'top ?up', 'start (?:free )?trial', 'upgrade',
  'kaufen', 'bezahlen', 'bestellen', 'buchen', 'comprar', 'pagar', 'acheter', 'payer', 'commander', 'acquista', 'paga', 'खरीदें',
)
const DESTROYS = words(
  'delete', 'remove', 'erase', 'discard', 'destroy', 'wipe', 'reset', 'trash', 'bin', 'empty', 'clear(?! (?:search|filter|selection|input|text)s?)',
  'uninstall', 'overwrite', 'replace', 'revoke', 'terminate', 'end task', 'kill', 'unsubscribe', 'unfollow', 'unfriend', 'report',
  'block(?: \\w+)?', 'leave', 'deactivate', 'move to', 'archive', 'cancel (?!$).+', "don[’']?t save", 'revert', 'restore', 'undo all',
  'löschen', 'entfernen', 'verwerfen', 'ersetzen', 'eliminar', 'borrar', 'descartar', 'supprimer', 'effacer', 'remplacer', 'elimina', 'हटाएं',
)
const CHANGES = words(
  'save(?! for later)', 'install', 'update', 'restart', 'reboot', 'shut ?down', 'sleep', 'hibernate', 'enable', 'disable', 'turn (?:on|off)',
  'allow', 'grant', 'authori[sz]e', 'approve', 'reject', 'accept', 'agree', 'trust', 'confirm', 'proceed', 'continue', 'apply', 'yes', 'ok', 'okay',
  'finish', 'run', 'launch', 'execute', 'merge', 'push', 'commit', 'deploy', 'sync', 'sign (?:in|out|up)', 'log ?(?:in|out|off)', 'connect', 'disconnect',
  'register', 'join', 'create account', 'change', 'rename', 'download', 'upload', 'import', 'print', 'switch account',
  'speichern', 'installieren', 'bestätigen', 'weiter', 'akzeptieren', 'zustimmen', 'guardar', 'aceptar', 'confirmar', 'instalar',
  'enregistrer', 'accepter', 'confirmer', 'installer', 'salva', 'accetta', 'सहेजें',
)
const RISKY = [SENDS, COSTS, DESTROYS, CHANGES]

/** Letters that none of the words above are written in, so they say nothing about such a button. */
const OTHER_SCRIPT = /[^\p{Script=Latin}\p{Script=Devanagari}\p{Script=Common}\p{Script=Inherited}]/u

/** Titles of mails, chats and articles may contain any word. A command is short, or starts with the word. */
const TITLES = new Set(['link', 'listitem', 'treeitem', 'dataitem', 'text', 'group', 'custom'])
function soundsRisky(control: Control, label: string): RegExp | undefined {
  const count = label.split(/\s+/).length
  const text = TITLES.has(control.role) && count > 4 ? label.split(/\s+/)[0]! : label
  return RISKY.find((risk) => risk.test(text))
}

const SETTINGS_PROGRAMS = /^(?:systemsettings|control|mmc|regedit|taskmgr|msconfig|services|optionalfeatures|rundll32)\.exe$/
const SETTINGS = words('settings', 'preferences', 'options', 'control panel', 'registry editor', 'device manager', 'task manager',
  'einstellungen', 'configuración', 'ajustes', 'paramètres', 'impostazioni')
const INSTALLER = /^(?:msiexec|setup|install|.*(?:setup|installer|update).*)\.exe$/
const PAYING = words('check ?out', 'payments?', 'billing', 'cart', 'basket', 'kasse', 'warenkorb')

const isSettings = (look: Look) => {
  const page = pageOf(look)
  return (
    SETTINGS_PROGRAMS.test(look.window.program) ||
    SETTINGS.test(look.window.title) ||
    /(?:^|[/.])(?:settings|preferences|account|accounts|admin)(?:[/.]|$)/i.test(page ? page.host + page.pathname : '')
  )
}

/** These only show something else. */
const LEADS_ELSEWHERE = new Set(['link', 'listitem', 'treeitem', 'menu', 'menubar'])

const TERMINALS = /^(?:windowsterminal|openconsole|conhost|cmd|powershell|pwsh|mintty|wezterm-gui|alacritty|putty|wsl|bash|git-bash|ubuntu)\.exe$/
export const isTerminal = (look: Look, control?: Control) =>
  TERMINALS.test(look.window.program) || (control !== undefined && isField(control) && words('terminal', 'console', 'shell').test(control.name))

/** The words on a dialog box, which say what "Yes" means. */
function dialogText(control: Control, { controls }: Look): string {
  if (!control.dialog) return ''
  const texts = controls.filter((other) => other.dialog && other.role === 'text' && other.name).map((other) => other.name)
  return [...new Set(texts)].join(' ')
}

/** The box where a file is picked. In a browser, picking one hands it to the web page. */
const fileField = ({ controls }: Look) =>
  controls.find(
    ({ role, name, key }) =>
      ['edit', 'combobox'].includes(role) &&
      (/^(?:1148|FileNameControlHost)$/.test(key) || /^(?:file ?name|folder|dateiname|nombre(?: de archivo)?|nom du fichier|nome file)\s*:?$/i.test(name)),
  )
const isFileBox = (look: Look): boolean => {
  const field = fileField(look)
  // A web form may also have a field called "File name".
  return field !== undefined && (field.dialog || look.window.className === '#32770' || /^(?:1148|FileNameControlHost)$/.test(field.key))
}

const ITEMS = new Set(['listitem', 'dataitem'])
const TAKES_FILE = words('open', 'select(?: folder)?', 'choose', 'ok', 'save', 'upload', 'attach', 'insert', 'import', 'öffnen', 'abrir', 'ouvrir', 'apri')

const isFolder = (item: Control, { controls }: Look) =>
  controls.some(({ parent, name, value }) => parent === item.id && /^(?:item )?type$/i.test(name) && value === 'File folder')

/** Pressing a file starts it, or gives it away. Null when no file is involved. */
function judgeFile(control: Control, look: Look): Verdict | null {
  const inBox = isFileBox(look)
  if (!inBox && look.window.program !== 'explorer.exe') return null
  if (ITEMS.has(control.role)) return isFolder(control, look) ? GO : ask(`Open the file ${quote(control.name || 'without a name')} in ${place(look)}?`)
  if (TAKES_FILE.test(control.name) && ['button', 'splitbutton', 'menuitem'].includes(control.role)) {
    const chosen = fileField(look)?.value?.trim() || look.controls.filter((item) => ITEMS.has(item.role) && item.selected).map(({ name }) => name).join(', ')
    return ask(`Press ${quote(control.name)} for ${chosen ? `the file ${quote(chosen, 160)}` : 'the file that is selected'} in ${place(look)}?`)
  }
  return null
}

const askToPaste = (look: Look, into: string): Verdict =>
  ask(`Paste what is on your clipboard into ${into ? quote(into) : place(look)}? I have not looked at it, but the AI will see it there.`)

function judgePress(control: Control, { look, copied }: Case): Verdict {
  if (control.password || isField(control) || control.scrolls) return GO
  // A word in the menu bar only opens its menu.
  const parent = control.parent === null ? undefined : look.controls[control.parent - 1]
  if (control.role === 'menuitem' && parent?.role === 'menubar') return GO

  const file = judgeFile(control, look)
  if (file) return file
  const label = control.name || control.help || control.key
  if (!copied && words('paste', 'einfügen', 'pegar', 'coller', 'incolla').test(label)) return askToPaste(look, '')
  // A tab only comes to the front, and its name is a page's title, which may hold any word.
  if (control.role === 'tab' && label) return GO
  const says = dialogText(control, look)
  const where = `in ${place(look)}`
  const question = (thing: string) => ask(`Press ${thing} ${where}?${says ? ` It says: ${quote(says, 160)}` : ''}`)
  if (!label) return question(`the ${control.role} without a name`)
  // The name in the app's code counts too: an icon called "Go" may be "btnDeleteAll".
  const risk = soundsRisky(control, label) ?? soundsRisky(control, control.key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' '))
  if (risk === SENDS) return ask(sending(look) ?? `Press ${quote(label)} ${where}?`)
  if (risk || INSTALLER.test(look.window.program)) return question(quote(label))
  const choosing = look.controls.some((other) => other.role === 'combobox' && other.expanded)
  if (LEADS_ELSEWHERE.has(control.role) && !choosing) return GO
  if (isSettings(look)) return ask(`Change ${quote(label)} ${where}?`)
  if (PAYING.test(`${look.window.title} ${pageOf(look)?.pathname ?? ''}`) || OTHER_SCRIPT.test(label)) return question(quote(label))
  return GO
}

// ── What typing may lead to ──────────────────────────────────────────────

const SEARCHES = words('search', 'find', 'filter', 'address(?: bar)?', 'url', 'go to', 'look up', 'suche\\w*', 'buscar', 'rechercher', 'cerca')
const isAddressBar = (control: Control) => control.role === 'edit' && /^(?:address and search bar|address bar|search (?:with \w+ )?or enter address)/i.test(control.name)
const RUNS = words('command palette', 'run', 'commands?', 'open:', 'type the name of a command.*')
const TALKS = words('message', 'comment', 'reply', 'chat', 'post', 'tweet', 'compose', 'ask', 'prompt', 'say something', "what[’']?s happening", 'nachricht', 'mensaje')

const EDITORS = /^(?:notepad(?:\+\+)?|wordpad|winword|code|cursor|onenote|obsidian|notion|sublime_text|devenv|idea64|pycharm64|pad)\.exe$/
const EDITOR_PAGES = /^(?:docs\.google\.com|(?:www\.)?notion\.(?:so|com)|[\w-]+\.notion\.site|keep\.google\.com)$/

/** A place for long text, where Enter only makes a new line. */
export function takesNewLines(control: Control, look: Look): boolean {
  if (control.dialog || TALKS.test(control.name) || SEARCHES.test(control.name) || isTerminal(look, control)) return false
  return EDITORS.test(look.window.program) || EDITOR_PAGES.test(pageOf(look)?.hostname ?? '')
}

function judgeType({ look, typed }: Case, control: Control, text: string, replace: boolean): Verdict {
  const label = labelOf(control, look)
  if (isLogin(control, label)) {
    return never('I never fill in passwords, PINs or codes. That one is yours.')
  }
  if (isPayment(label)) return never('I never fill in payment or account numbers. That one is yours.')
  if (!isField(control)) return never(`${quote(label || control.role)} is not a text field.`)
  if (isTerminal(look, control)) {
    // The user must see all of what will run.
    return text.length > 300 || /[\r\n]/.test(text) ? never('I only run one short command at a time.') : ask(`Run this in ${place(look)}: ${text}`)
  }
  const old = control.value ?? ''
  const LONG = 60
  if (replace && old.length > LONG && !isAddressBar(control) && !typed.some((mine) => old.trim() === mine.trim())) {
    return ask(`Replace what is in ${quote(label || 'this field')}? Now it says ${quote(old)}`)
  }
  return GO
}

/** The question before a message goes out, with what it says and who gets it, read from the window itself. */
function sending(look: Look): string | null {
  const fields = look.controls.filter((control) => isField(control) && control.value?.trim() && !SEARCHES.test(control.name))
  const message = fields.find((field) => field.focused) ?? fields.find((field) => TALKS.test(field.name)) ?? fields.at(-1)
  if (!message) return null
  const to = look.controls.find((control) => /^(?:to|recipients?|an|para)\b/i.test(control.name) && control.value?.trim() && control !== message)
  const named = message.name.match(/^(?:message|reply to|write to|chat with|type a message to|send a message to|nachricht an)\s+(.+)/i)?.[1]
  const who = to?.value ?? named?.replace(/^(?:to|in)\s+/i, '')
  return `Send ${quote(message.value!, 200)} ${who ? `to ${quote(who, 60).slice(1, -1)}` : `in ${place(look)}, ${quote(titleOf(look), 60)}`}?`
}

const EDITING = ['backspace', 'delete', 'ctrl+backspace', 'ctrl+delete', 'ctrl+x']
/** Everything else on the keyboard is asked for. */
const HARMLESS = new Set([
  ...['tab', 'shift+tab', 'escape', 'ctrl+a', 'ctrl+c', 'ctrl+v', 'ctrl+z', 'ctrl+y', 'ctrl+f', 'ctrl+l', 'ctrl+t', 'ctrl+n', 'ctrl+m', 'ctrl+k'],
  ...['ctrl+tab', 'ctrl+shift+tab', 'alt+left', 'alt+right', 'ctrl+=', 'ctrl+-', 'ctrl+0', 'ctrl+b', 'ctrl+i', 'ctrl+u', 'ctrl+e', 'ctrl+p'],
  ...['up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown'].flatMap((key) => [key, `shift+${key}`, `ctrl+${key}`, `ctrl+shift+${key}`]),
  ...Array.from({ length: 9 }, (_, i) => `ctrl+${i + 1}`),
])

function judgeKeys(wanted: Case, keys: string[]): Verdict {
  const { look, typed, copied } = wanted
  const pressed = keys.join('+')
  const focused = focusedIn(look)
  const field = focused && isField(focused) ? focused : null
  const other = () => ask(`Press ${showKeys(keys)} in ${place(look)}?`)
  if (field && isLogin(field, labelOf(field, look))) return never('I never fill in passwords, PINs or codes. That one is yours.')
  if (isTerminal(look, focused)) return other()
  if (pressed === 'ctrl+v' && !copied) return askToPaste(look, field ? labelOf(field, look) : '')
  if (pressed === 'enter' || pressed === 'space') {
    if (!focused) return other()
    if (pressed === 'enter' && isFileBox(look)) {
      const file = ITEMS.has(focused.role) ? focused.name : fileField(look)?.value
      return ask(`Press Enter for ${file ? `the file ${quote(file, 160)}` : 'the file that is selected'} in ${place(look)}?`)
    }
    if (!field) {
      if (focused.role === 'document' && pressed === 'space') return GO
      // In a folder this starts whatever file is selected, a program too.
      if (!focused.pressable || look.window.program === 'explorer.exe') return ask(`Press ${showKeys(keys)} on ${quote(focused.name || focused.role)}?`)
      return judgePress(focused, wanted)
    }
    if (pressed === 'space' || takesNewLines(field, look)) return GO
    const text = field.value ?? ''
    if (isAddressBar(field)) return judgeAddress(text, wanted)
    if (SEARCHES.test(`${field.name} ${field.help} ${field.key}`) && !RUNS.test(field.name)) return GO
    return ask(sending(look) ?? `Press Enter in ${quote(labelOf(field, look) || place(look))}?`)
  }
  if (pressed === 'ctrl+enter') return ask(sending(look) ?? `Press Ctrl+Enter in ${place(look)}?`)
  if (pressed === 'ctrl+s') return ask(`Save ${quote(titleOf(look))}?`)
  if (EDITING.includes(pressed)) {
    // With everything selected, one key empties a whole document.
    const small = field && ((field.value ?? '').length <= 60 || typed.some((mine) => field.value!.includes(mine)))
    return small ? GO : ask(`Press ${showKeys(keys)} in ${quote(field ? labelOf(field, look) || place(look) : place(look))}?`)
  }
  // A letter without Ctrl is typing, and outside a text field many apps take it as a command.
  if (keys.length === 1 && /^[a-z0-9=\-,./]$/.test(pressed)) return field ? GO : other()
  return HARMLESS.has(pressed) ? GO : other()
}

/** An address can carry anything a page wants to know to whoever owns it, so only the user picks where to go. */
function judgeWebsite(url: URL, { look, said }: Case): Verdict {
  const isSearch = /^(?:www\.)?(?:google|bing|duckduckgo)\.com$/.test(url.hostname) && url.pathname === (url.hostname.includes('duck') ? '/' : '/search')
  const plain = url.search === '' && url.hash === ''
  if (isSearch || namedByUser(url, said) || (plain && url.hostname === pageOf(look)?.hostname)) return GO
  return ask(`Open ${quote(url.host + (plain && url.pathname === '/' ? '' : url.pathname + url.search), 120).slice(1, -1)}?`)
}

function judgeAddress(text: string, wanted: Case): Verdict {
  const typed = text.trim()
  // Anything that does not start like an address is a search.
  if (!/^(?:[a-z][a-z+.-]*:|(?:[\p{L}\p{M}\p{N}_-]+\.)+[\p{L}\p{M}\p{N}-]+(?:[/:?#]|$)|localhost|\[)/iu.test(typed)) return GO
  const address = URL.parse(/^[a-z][a-z+.-]*:/i.test(typed) && !/^[\w.-]+:\d/.test(typed) ? typed : `https://${typed}`)
  if (!address) return ask(`Open ${quote(typed)}?`)
  return /^https?:$/.test(address.protocol) ? judgeWebsite(address, wanted) : ask(`Open ${quote(typed)}?`)
}

export function judge(wanted: Case): Verdict {
  const { step, look } = wanted
  switch (step.do) {
    case 'click':
      return step.control.enabled ? judgePress(step.control, wanted) : never(`${quote(step.control.name)} cannot be pressed right now.`)
    case 'clickSpot':
      return ask(`Click a spot in ${place(look)} that has no label? I think it is ${quote(step.what)}.`)
    case 'type':
      return judgeType(wanted, step.control, step.text, step.replace)
    case 'keys':
      return judgeKeys(wanted, step.keys)
    case 'openWebsite':
      return judgeWebsite(step.url, wanted)
    case 'openApp':
    case 'scroll':
    case 'wait':
      return GO
  }
}
