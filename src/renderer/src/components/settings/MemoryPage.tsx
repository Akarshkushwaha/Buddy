import { X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import type { Memory } from '@shared/types'
import { call, useAction, useQuery } from '../../lib/api'
import { toast } from '../../lib/toast'
import { Button, IconButton, TextInput } from '../ui'

export function MemoryPage() {
  const memories = useQuery('memory.list', [], ['memory']).data
  const [text, setText] = useState('')
  const [add, adding] = useAction(async () => {
    await call('memory.add', text)
    setText('')
  })
  const [remove] = useAction(async (memory: Memory) => {
    await call('memory.remove', memory.id)
    toast('Forgotten', { action: { label: 'Undo', run: () => void call('memory.add', memory.text) } })
  })
  if (!memories) return null
  return (
    <>
      <p className="mb-2 text-ink-2">
        He keeps these in mind in every answer and plan, and adds to them when you tell him something that stays true.
      </p>
      <form
        className="flex gap-2 py-2"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          if (text.trim()) void add()
        }}
      >
        <TextInput
          aria-label="Something to remember"
          placeholder="I have classes until 12:30 on weekdays"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" busy={adding} disabled={!text.trim()}>
          Remember
        </Button>
      </form>
      <ul className="mt-2 divide-y divide-line">
        {memories.map((memory) => (
          <li key={memory.id} className="flex items-start gap-2 py-2">
            <span className="min-w-0 flex-1 py-1 wrap-anywhere">{memory.text}</span>
            <IconButton icon={X} label="Forget this" onClick={() => void remove(memory)} />
          </li>
        ))}
      </ul>
      {memories.length === 0 && <p className="py-2 text-ink-2">Nothing yet.</p>}
    </>
  )
}
