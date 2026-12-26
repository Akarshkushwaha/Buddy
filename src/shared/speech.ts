/** More than this in one clip would keep him silent for too long. */
const LONGEST_CLIP = 200
/** The first clip is short, so the voice starts soon while the rest is still being made. */
const LONGEST_FIRST_CLIP = 60

/** The words a person would say: no Markdown marks, code or full web addresses. */
export function spokenText(markdown: string): string {
  return markdown
    .replace(/```.*?(```|$)/gs, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/(?:www\.)?([^\s/)]+)[^\s)]*/g, '$1')
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '')
    .replace(/~(?=\d)/g, 'about ')
    .split('\n')
    .map((line) =>
      line
        .replace(/^[\s>#]*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ x]\]\s+)?/i, '')
        .replace(/[*`]|~~|(?<![a-z\d])_+|_+(?![a-z\d])/gi, '')
        .replace(/\s*\|[\s|:-]*/g, ', ')
        .replace(/^[\s,-]+|[\s,]+$/g, ''),
    )
    .filter(Boolean)
    // Headings and list items have no full stop, and without one the voice runs them together.
    .map((line) => (/[.!?:;…।]["')]*$/.test(line) ? line : `${line}.`))
    .join(' ')
}

/** Cuts a sentence that is too long for one clip, after a comma if there is one and otherwise between words. */
function pieces(sentence: string): string[] {
  if (sentence.length <= LONGEST_CLIP) return [sentence]
  const head = sentence.slice(0, LONGEST_CLIP)
  const comma = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': ')) + 1
  const at = comma || head.lastIndexOf(' ') + 1 || LONGEST_CLIP
  return [sentence.slice(0, at).trim(), ...pieces(sentence.slice(at).trim())]
}

/** Short sentences are joined up to here. The next clip has to be ready before the current one ends. */
const LONGEST_JOINED = 100

/** The first words of a long sentence, up to a comma, so that he does not have to think up all of it before he starts. */
function opening(sentence: string): string[] {
  const comma = sentence.length > LONGEST_FIRST_CLIP ? sentence.slice(0, LONGEST_FIRST_CLIP).search(/(?<=^.{14,}[,;:]) /) : -1
  return comma < 0 ? [sentence] : [sentence.slice(0, comma), sentence.slice(comma + 1)]
}

/** Whole sentences where possible, joined up to the clip length so that short ones do not sound chopped. */
export function speechClips(text: string): string[] {
  const clips: string[] = []
  const sentences = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)]
  for (const piece of sentences.flatMap(({ segment }, index) => (index === 0 ? opening(segment.trim()) : [segment.trim()]).flatMap(pieces))) {
    const last = clips.at(-1)
    const limit = clips.length === 1 ? LONGEST_FIRST_CLIP : LONGEST_JOINED
    if (last !== undefined && last.length + 1 + piece.length <= limit) clips[clips.length - 1] = `${last} ${piece}`
    else clips.push(piece)
  }
  return clips
}
