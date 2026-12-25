const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** What Whisper makes of "Hey Buddy" at the start of a sentence, with whatever comma follows. */
const NAME = /^\W*(?:(?:(?:hey|hi|hello|ok|okay|a|eh)[\s,.!-]+)?(?:buddy|buddie|budy|bady|bodhi|badi)|(?:hey|hi)[\s,.!-]+(?:body|birdie|betty))\b[\s,.!?:;…-]*/i

/** Takes his name off the front, however often it was said. */
export function withoutName(text: string): string {
  let rest = text.trim()
  while (NAME.test(rest)) rest = rest.replace(NAME, '')
  return rest && rest[0]!.toUpperCase() + rest.slice(1)
}

export const saysHisName = (text: string) => /\bbudd(?:y|ie)/i.test(text)

const NO =
  /\b(?:no|nope|nah|not|dont|never|stop|wait|cancel|hold on|leave it|forget it|nahi|mat)\b/
const YES =
  /^(?:(?:um|uh|oh|well|ok|okay) )*(?:yes|yeah|yea|yep|yup|ya|sure|ok|okay|go ahead|go on|go for it|do it|do that|send it|please|please do|of course|sounds good|looks good|right|correct|fine|absolutely|definitely|perfect|great|haan|ha|ji)\b/
/** Someone who agrees with a condition has not agreed yet. */
const CONDITION = /\b(?:but|except|instead|unless|only if|change|after|before|first|actually)\b/

/** Null when it is neither. Anything doubtful must not count as a yes: something may be sent because of it. */
export function yesOrNo(text: string): boolean | null {
  const words = plain(withoutName(text)).replace(/\bno (?:problem|worries)\b/g, 'yes')
  if (NO.test(words)) return false
  if (CONDITION.test(words) || words.split(' ').length > 8) return null
  return YES.test(words) || null
}

/** What he does at once, without asking the AI. */
export function quickCommand(text: string): 'stop' | 'sleep' | 'hide' | null {
  const words = plain(withoutName(text)).replace(/^(?:please|okay|ok|oh|no) (?=.)|(?: please| now| buddy)+$/g, '')
  if (/^(?:stop|stop it|stop that|stop talking|be quiet|quiet|shut up|never ?mind|forget it|cancel|cancel that|nothing|thats all|enough)$/.test(words)) return 'stop'
  if (/^(?:go to sleep|sleep|go to bed|good night|goodnight|take a nap)$/.test(words)) return 'sleep'
  if (/^(?:hide|hide yourself|go away|go hide|leave|disappear|bye|bye bye|goodbye|see you|see you later)$/.test(words)) return 'hide'
  return null
}

/** He was still in the middle of the sentence when he paused to think. */
export const unfinished = (text: string) =>
  /(?:\b(?:and|or|but|so|because|then|to|the|a|an|for|with|of|um|uh|my|at|on|in|by|from)|,|\.{3}|…)[\s.]*$/i.test(text.trim())
