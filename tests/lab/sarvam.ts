import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { languages } from '@shared/languages'
import { capture, say, sendChat, takeDown, transcribe } from '../../src/main/ai'
import { openDb } from '../../src/main/db'
import { saveSettings, setKey, useCipher } from '../../src/main/db/settings'
import { listTasks } from '../../src/main/db/tasks'
import { addDays, toDay, toMs } from '@shared/time'
import { makePlan } from '../../src/main/planner'

// Real requests to Sarvam in every language: Bulbul says a sentence, Saaras hears it, and Sarvam 105B does what it asks for.

/** "Add a task for tomorrow: send the invoice to Priya", the way people say it. */
const REQUESTS: Record<string, string> = {
  en: 'Add a task for tomorrow: send the invoice to Priya.',
  hi: 'कल के लिए एक task जोड़ दो, Priya को invoice भेजना है।',
  bn: 'কালকের জন্য একটা task যোগ করো, Priya-কে invoice পাঠাতে হবে।',
  gu: 'કાલ માટે એક task ઉમેરો, Priya ને invoice મોકલવાનું છે.',
  kn: 'ನಾಳೆಗೆ ಒಂದು task ಸೇರಿಸು, Priya ಗೆ invoice ಕಳುಹಿಸಬೇಕು.',
  ml: 'നാളത്തേക്ക് ഒരു task ചേർക്കൂ, Priya-ക്ക് invoice അയക്കണം.',
  mr: 'उद्यासाठी एक task जोड, Priya ला invoice पाठवायचं आहे.',
  od: 'କାଲି ପାଇଁ ଗୋଟିଏ task ଯୋଡ଼, Priya ଙ୍କୁ invoice ପଠାଇବାକୁ ହେବ।',
  pa: 'ਕੱਲ੍ਹ ਲਈ ਇੱਕ task ਜੋੜੋ, Priya ਨੂੰ invoice ਭੇਜਣਾ ਹੈ।',
  ta: 'நாளைக்கு ஒரு task சேர், Priya-க்கு invoice அனுப்பணும்.',
  te: 'రేపటికి ఒక task జోడించు, Priya కి invoice పంపాలి.',
}

const [root = '', only, folder] = process.argv.slice(2)
const key = readFileSync(join(root, '.env.local'), 'utf8').match(/^SARVAM_API_KEY="?([^"\r\n]*)/m)?.[1]
if (!key) throw new Error('Put SARVAM_API_KEY=... into .env.local first.')
useCipher({ encrypt: String, decrypt: String })

const timed = async <T>(work: Promise<T>): Promise<[T, string]> => {
  const start = performance.now()
  return [await work, `${((performance.now() - start) / 1000).toFixed(1)} s`]
}

let failed = 0
for (const { code, name } of languages.filter(({ code }) => !only || only === 'all' || only.split(',').includes(code))) {
  // A new database for every language, so that no answer leans on the one before.
  openDb(':memory:')
  setKey('sarvam', key)
  saveSettings({ speechLanguage: code === 'mr' ? 'mr' : null, dictionary: ['Priya'] })
  try {
    const [wav, saying] = await timed(say(REQUESTS[code]!))
    if (folder) writeFileSync(join(folder, `${code}.wav`), wav)
    const [heard, hearing] = await timed(transcribe(wav, 'audio/wav'))
    const [{ text }, thinking] = await timed(sendChat(heard, { spoken: true }))
    const [task] = listTasks()
    const right = task?.dueDate != null && listTasks().length === 1
    if (!right) failed++
    console.log(`${right ? 'ok    ' : 'FAILED'} ${name}: said in ${saying}, heard in ${hearing}, done in ${thinking}`)
    console.log(`       heard: ${heard}\n       task:  ${task ? `${task.title}, ${task.dueDate}` : 'none'}\n       reply: ${text}`)
  } catch (error) {
    failed++
    console.log(`FAILED ${name}: ${(error as Error).message}`)
  }
}

openDb(':memory:')
setKey('sarvam', key)
const [taken, taking] = await timed(takeDown(await say('Um, send the invoice to Priya on Friday, no, on Thursday.'), 'audio/wav'))
console.log(`Dictate in ${taking}\n       said: ${taken.raw}\n       text: ${taken.text}`)

const [caught, catching] = await timed(capture('शुक्रवार को client demo है, उससे पहले README finish करना है, और gym every morning at 7'))
console.log(`Capture in ${catching}, ${caught.usedAi ? 'by Sarvam' : 'FAILED, by rules'}`)
if (!caught.usedAi) failed++
for (const task of caught.tasks) console.log(`       ${task.kind}: ${task.title}, ${task.dueDate} ${task.dueTime ?? ''} ${task.repeat ?? ''}`)

const [plan, planning] = await timed(makePlan('सिर्फ दो घंटे का काम', toMs(addDays(toDay(Date.now()), 1), '10:00')))
console.log(`Plan in ${planning}: ${JSON.stringify(plan).slice(0, 900)}`)
process.exit(failed ? 1 : 0)
