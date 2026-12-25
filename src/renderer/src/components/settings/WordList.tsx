import { X } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import { Button, TextInput } from '../ui'

/** Words to add and take away. Several can be typed at once, with commas between them. */
export function WordList({
  id,
  words,
  onChange,
  placeholder,
  suggestions = [],
}: {
  id: string
  words: string[]
  onChange: (words: string[]) => void
  placeholder: string
  suggestions?: string[]
}) {
  const [text, setText] = useState('')
  const listId = useId()
  const known = new Set(words.map((word) => word.toLowerCase()))
  const add = (event: FormEvent) => {
    event.preventDefault()
    const fresh: string[] = []
    for (const word of text.split(',').map((part) => part.trim())) {
      if (!word || known.has(word.toLowerCase())) continue
      known.add(word.toLowerCase())
      fresh.push(word)
    }
    if (fresh.length > 0) onChange([...words, ...fresh])
    setText('')
  }
  return (
    <>
      <form className="flex gap-2" onSubmit={add}>
        <TextInput
          id={id}
          list={listId}
          placeholder={placeholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" disabled={!text.trim()}>
          Add
        </Button>
      </form>
      <datalist id={listId}>
        {suggestions
          .filter((word) => !known.has(word.toLowerCase()))
          .map((word) => (
            <option key={word} value={word} />
          ))}
      </datalist>
      {words.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {words.map((word) => (
            <li key={word} className="flex max-w-full items-center handcut bg-wash pl-3 text-sm">
              <span className="truncate py-1">{word}</span>
              <button
                type="button"
                aria-label={`Remove ${word}`}
                title={`Remove ${word}`}
                onClick={() => onChange(words.filter((other) => other !== word))}
                className="shrink-0 rounded-md p-1.5 text-ink-3 hover:text-ink"
              >
                <X size={13} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
