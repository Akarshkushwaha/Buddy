/** A language Buddy hears and speaks through Sarvam. The code is what speech models call it. */
export interface Language {
  code: string
  name: string
  /** Its letters, by which a text is recognised. */
  letters: RegExp
}

const inScript = (script: string) => new RegExp(`\\p{Script=${script}}`, 'u')

export const languages: Language[] = [
  { code: 'en', name: 'English', letters: inScript('Latin') },
  { code: 'hi', name: 'Hindi', letters: inScript('Devanagari') },
  { code: 'bn', name: 'Bengali', letters: inScript('Bengali') },
  { code: 'gu', name: 'Gujarati', letters: inScript('Gujarati') },
  { code: 'kn', name: 'Kannada', letters: inScript('Kannada') },
  { code: 'ml', name: 'Malayalam', letters: inScript('Malayalam') },
  { code: 'mr', name: 'Marathi', letters: inScript('Devanagari') },
  { code: 'od', name: 'Odia', letters: inScript('Oriya') },
  { code: 'pa', name: 'Punjabi', letters: inScript('Gurmukhi') },
  { code: 'ta', name: 'Tamil', letters: inScript('Tamil') },
  { code: 'te', name: 'Telugu', letters: inScript('Telugu') },
]

/**
 * The language a text is written in. One word in Indian letters decides, because such sentences are full of English
 * words. Hindi and Marathi share their letters, so there the language the user speaks decides.
 */
export function languageOf(text: string, spoken: string | null = null): string {
  const found = languages.filter(({ code, letters }) => code !== 'en' && letters.test(text))
  return (found.find(({ code }) => code === spoken) ?? found[0])?.code ?? 'en'
}
