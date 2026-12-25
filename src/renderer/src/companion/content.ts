import type { BuddyState } from '@shared/types'

/** What his speech bubble shows. */
export interface Content {
  /** What he understood, so that a wrong word is noticed. */
  heard: string | null
  says: string | null
  /** The one thing he is doing now. */
  step: string | null
  done: string[]
  mode: 'listening' | 'thinking' | 'working' | 'talking' | 'asking' | 'typing'
  /** Something is going on that Esc stops. */
  stoppable: boolean
}

const MOST_DONE = 3
/** One page of the bubble. Longer answers turn the page as he speaks. */
const PAGE = 150

function doneLines(state: BuddyState): string[] {
  const labels = state.actions.map((action) => action.label)
  const more = labels.length - MOST_DONE
  return more > 0 ? [...labels.slice(0, MOST_DONE), `and ${more} more`] : labels
}

/** Null when there is nothing to say. */
export function contentOf(state: BuddyState, typing: boolean): Content | null {
  const { activity, heard, says, step } = state
  const nothing = { heard: null, says: null, step: null, done: [] }
  if (typing) return { ...nothing, mode: 'typing', stoppable: false }
  switch (activity) {
    case 'idle':
    case 'sleeping':
      return null
    case 'listening':
      // After an answer he keeps listening for a moment. What he just said has to stay readable.
      return { ...nothing, heard, says: heard ? null : says, done: heard ? [] : doneLines(state), mode: 'listening', stoppable: true }
    case 'thinking':
      return { ...nothing, heard, mode: 'thinking', stoppable: true }
    case 'working':
      return { heard, says: null, step, done: doneLines(state), mode: 'working', stoppable: true }
    case 'asking':
      return { ...nothing, says, mode: 'asking', stoppable: true }
    case 'talking':
    case 'sorry':
      return { ...nothing, says, done: doneLines(state), mode: 'talking', stoppable: false }
  }
}

/** Cuts a text into pages at the ends of sentences, or between words when a sentence is too long. */
export function pagesOf(text: string): string[] {
  const pages: string[] = []
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)) {
    for (const piece of split(segment)) {
      const last = pages.at(-1)
      if (last !== undefined && last.length + piece.length <= PAGE) pages[pages.length - 1] = last + piece
      else pages.push(piece)
    }
  }
  return pages
}

function split(sentence: string): string[] {
  if (sentence.length <= PAGE) return [sentence]
  const at = sentence.lastIndexOf(' ', PAGE) + 1 || PAGE
  return [sentence.slice(0, at), ...split(sentence.slice(at))]
}

/** The page he is on after so many spoken letters, and how many letters of it are out. */
export function pageAt(pages: string[], spoken: number): { page: number; letters: number } {
  let before = 0
  for (const [page, text] of pages.entries()) {
    if (spoken <= before + text.length || page === pages.length - 1) return { page, letters: spoken - before }
    before += text.length
  }
  return { page: 0, letters: 0 }
}

/** How long the last words stay after he has finished, in milliseconds. */
export const lingers = ({ says, done }: Content) => Math.min(2200 + (says?.length ?? 0) * 18 + done.length * 900, 7000)
