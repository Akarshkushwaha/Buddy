import type { Control } from './types'

// Which fields hold passwords, codes and payment details. The helper process uses this too, so what is in them is not even read.

/** Matches whole words, in any language. */
export const words = (...list: string[]) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${list.join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'iu')

/** What a control is called, or the text right before it when it has no name of its own. */
export function labelOf(control: Control, { controls }: { controls: Control[] }): string {
  if (control.name || control.help) return [control.name, control.help].filter(Boolean).join(' ')
  const before = controls[control.id - 2]
  return before?.role === 'text' && before.parent === control.parent ? before.name : ''
}

const SECRETS = words(
  'pass ?words?', 'pass ?phrase', 'pass ?code', 'pin', 'otp', 'one[- ]time', '(?:verification|security|auth\\w*|confirmation|login|sms|access|backup|recovery) (?:code|key)',
  '2fa', 'two[- ]factor', '(?:6|six)[- ]digit', '(?:recovery|seed|secret) phrase', '(?:secret|private|api|license) key', '(?:access|api) token',
  'passwort', 'kennwort', 'contraseña', 'mot de passe',
)
const PAYMENT = words(
  '(?:card|account|routing) (?:number|no\\.?)', '(?:credit|debit) card', 'cardholder', 'name on card', 'cvv2?', 'cvc2?', 'csc', 'expir(?:y|ation|es).*',
  'mm ?/ ?yy(?:yy)?', 'iban', 'swift', 'bic', 'sort code', 'ifsc', 'upi(?: id)?', 'kartennummer', 'ssn', 'social security number', 'aadhaar', 'pan number',
)
/** Codes in web pages: autocomplete names such as "cc-number" and "one-time-code" often become the id. */
const SECRET_KEYS = /pass(?:word|wd|code)|\botp\b|one-?time|cc-?(?:num|csc|exp|name)|card-?(?:num|no)|cvv|cvc|\bpin\b/i

export const isLogin = (control: Control, label: string): boolean =>
  control.password || SECRETS.test(label) || SECRET_KEYS.test(control.key)
export const isPayment = (label: string): boolean => PAYMENT.test(label)

const FIELDS = new Set(['edit', 'combobox', 'spinner'])
/** Also a password that is shown in plain letters, which Windows no longer calls a password field. */
export function isSecret(control: Control, look: { controls: Control[] }): boolean {
  if (control.password) return true
  // A page or a group may be called "Change password" too, but without text of its own that is only a title.
  if (!FIELDS.has(control.role) && (control.role === 'document' || control.value === null)) return false
  const label = labelOf(control, look)
  return isLogin(control, label) || isPayment(label)
}
