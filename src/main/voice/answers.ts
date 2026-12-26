const plain = (text: string) =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()

/** Matches whole words. The usual \b knows only English letters. */
const words = (...lists: string[]) => new RegExp(`(?<![^ ])(?:${lists.join('|').normalize('NFC')})(?![^ ])`, 'u')
const start = (...lists: string[]) => new RegExp(`^(?:${lists.join('|').normalize('NFC')})(?![^ ])`, 'u')
const whole = (...lists: string[]) => new RegExp(`^(?:${lists.join('|').normalize('NFC')})$`, 'u')

/** What speech recognition makes of "Hey Buddy" at the start of a sentence, with whatever comma follows. */
const NAME = /^[^\p{L}\p{N}]*(?:(?:(?:hey|hi|hello|ok|okay|a|eh|हे|है|हाय|हेलो|अरे|ओके)[\s,.!-]+)?(?:buddy|buddie|budy|bady|bodhi|badi|बडी|बड्डी|बड़ी)|(?:hey|hi)[\s,.!-]+(?:body|birdie|betty))(?![\p{L}\p{M}\p{N}])[\s,.!?:;…।-]*/iu

/** Takes his name off the front, however often it was said. */
export function withoutName(text: string): string {
  let rest = text.trim()
  while (NAME.test(rest)) rest = rest.replace(NAME, '')
  return rest && rest[0]!.toUpperCase() + rest.slice(1)
}

export const saysHisName = (text: string) => /\bbudd(?:y|ie)|बडी|बड्डी/i.test(text)

const NO = words(
  'no|nope|nah|not|dont|never|stop|wait|cancel|hold on|leave it|forget it',
  // Hindi and Marathi, also in English letters
  'nahi|nahin|nai|mat|ruko|rehne do|chhodo|नहीं|नही|नाही|नको|मत|न|रुको|रुकिए|रहने दो|रहने दीजिए|छोड़ो|थांब|कैंसल|कैंसिल',
  // Bengali, Gujarati, Punjabi, Odia
  'না|থাক|થોભો|ના|નહીં|નહિ|ਨਹੀਂ|ਨਾ|ਰੁਕੋ|ନା|ନାହିଁ',
  // Tamil, Telugu, Kannada, Malayalam
  'இல்லை|வேண்டாம்|வேணாம்|కాదు|వద్దు|లేదు|ಇಲ್ಲ|ಬೇಡ|അല്ല|ഇല്ല|വേണ്ട',
)
const YES = start(
  '(?:(?:um|uh|oh|well|ok|okay) )*(?:yes|yeah|yea|yep|yup|ya|sure|ok|okay|go ahead|go on|go for it|do it|do that|send it|please|please do|of course|sounds good|looks good|right|correct|fine|absolutely|definitely|perfect|great)',
  '(?:haan|han|ha|haa|ji|haanji|bilkul|theek hai|thik hai|sahi hai|kar do|bhej do|हाँ|हां|हा|जी|बिल्कुल|बिलकुल|ठीक है|ठीक|सही है|कर दो|कर दीजिए|भेज दो|भेज दीजिए|ओके|यस|हो$|होय|चालेल|ठीक आहे)',
  'হ্যাঁ|হাঁ|ঠিক আছে|હા|ઠીક છે|ਹਾਂ|ਹਾਂਜੀ|ਠੀਕ ਹੈ|ହଁ|ଠିକ ଅଛି',
  'ஆமா|ஆமாம்|சரி|ஓகே|అవును|సరే|ಹೌದು|ಸರಿ|അതെ|ശരി',
)
/** Someone who agrees with a condition has not agreed yet. */
const CONDITION = words(
  'but|except|instead|unless|only if|change|after|before|first|actually',
  'kya|lekin|magar|par|pehle|baad|agar|sirf|badal|क्या|लेकिन|मगर|पर|पहले|बाद|अगर|सिर्फ|बदल|बदलो|पण|आधी|नंतर',
  'কিন্তু|আগে|পরে|પણ|પહેલાં|પછી|ਪਰ|ਪਹਿਲਾਂ|ਬਾਅਦ|କିନ୍ତୁ|ଆଗରୁ|ପରେ',
  'ஆனால்|ஆனா|முன்னாடி|அப்புறம்|కానీ|ముందు|తర్వాత|ಆದರೆ|ಮೊದಲು|ನಂತರ|പക്ഷേ|മുമ്പ്|ശേഷം',
)

/** Null when it is neither. Anything doubtful must not count as a yes: something may be sent because of it. */
export function yesOrNo(text: string): boolean | null {
  const said = plain(withoutName(text)).replace(/\bno (?:problem|worries)\b/g, 'yes')
  if (NO.test(said)) return false
  if (CONDITION.test(said) || said.split(' ').length > 8) return null
  return YES.test(said) || null
}

const STOP = whole(
  'stop|stop it|stop that|stop talking|be quiet|quiet|shut up|never ?mind|forget it|cancel|cancel that|nothing|thats all|enough',
  '(?:bas|ruko|ruk jao|chup|chup raho|band karo|rehne do|kuch nahi|kuch nahin)',
  '(?:बस|बस करो|रुको|रुक जाओ|चुप|चुप रहो|चुप हो जाओ|बंद करो|रहने दो|कुछ नहीं|stop करो|cancel करो)',
  'থামো|চুপ|થોભો|બસ|ਰੁਕੋ|ਬੱਸ|ବନ୍ଦ କର|நிறுத்து|போதும்|ఆపు|చాలు|ನಿಲ್ಲಿಸು|ಸಾಕು|നിർത്തൂ|മതി|थांब|पुरे',
)
const SLEEP = whole('go to sleep|sleep|go to bed|good night|goodnight|take a nap', 'so jao|shubh ratri|सो जाओ|सो जा|शुभ रात्रि|गुड नाइट')
const HIDE = whole(
  'hide|hide yourself|go away|go hide|leave|disappear|bye|bye bye|goodbye|see you|see you later',
  'chhup jao|chale jao|chhip jao|छुप जाओ|छिप जाओ|चले जाओ|जाओ|बाय|बाय बाय|अलविदा',
)

/** What he does at once, without asking the AI. */
export function quickCommand(text: string): 'stop' | 'sleep' | 'hide' | null {
  const said = plain(withoutName(text)).replace(/^(?:please|okay|ok|oh|no|अच्छा|प्लीज) (?=.)|(?: please| now| buddy| अब| प्लीज)+$/g, '')
  if (STOP.test(said)) return 'stop'
  if (SLEEP.test(said)) return 'sleep'
  if (HIDE.test(said)) return 'hide'
  return null
}

/** He was still in the middle of the sentence when he paused to think. */
export const unfinished = (text: string) =>
  /(?:\b(?:and|or|but|so|because|then|to|the|a|an|for|with|of|um|uh|my|at|on|in|by|from|aur|lekin|kyunki|matlab)|(?:^|\s)(?:और|या|लेकिन|क्योंकि|मतलब|तो|कि)|,|\.{3}|…)[\s.।]*$/i.test(text.trim())
