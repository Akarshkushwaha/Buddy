import { Copy, Trash2 } from 'lucide-react'
import { useState } from 'react'
import Markdown, { type Components } from 'react-markdown'
import { dayLabel, toClock, toDay } from '@shared/time'
import type { ChatAction, ChatMessage, Dictation } from '@shared/types'
import { call, useAction, useQuery } from '../../lib/api'
import { openLink } from '../../lib/links'
import { navigate } from '../../lib/nav'
import { toast } from '../../lib/toast'
import { Button, IconButton, Section, TextButton } from '../ui'
import { ConfirmDialog } from './ConfirmDialog'
import { settingsPage } from './pages'

function linkOf({ kind, id }: ChatAction): (() => void) | null {
  if (kind === 'task') return () => navigate('tasks', id ?? undefined)
  if (kind === 'plan') return () => navigate('today')
  if (kind === 'memory') return () => settingsPage.set('memory')
  if (kind === 'computer') return null
  return () => navigate(kind === 'note' ? 'notes' : 'projects', id ?? undefined)
}

const components: Components = {
  a: ({ href = '', children }) => (
    <TextButton title={href} onClick={() => openLink(href)}>
      {children}
    </TextButton>
  ),
}

const prose =
  'wrap-anywhere [&>*+*]:mt-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_:is(strong,h1,h2,h3,h4)]:font-semibold [&_code]:font-mono [&_code]:text-[0.92em] [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-wash [&_pre]:p-3'

function Said({ message }: { message: ChatMessage }) {
  if (message.role === 'user') {
    return (
      <p className="voice mt-5 text-lg leading-snug wrap-anywhere">
        “{message.text}” <span className="font-sans text-sm font-normal text-ink-3">{toClock(message.createdAt)}</span>
      </p>
    )
  }
  return (
    <div className="mt-1 pl-4 text-ink-2">
      <div className={prose}>
        {/* A picture would be fetched from the web just by showing the reply, and its address could carry data out. */}
        <Markdown components={components} disallowedElements={['img']}>
          {message.text}
        </Markdown>
      </div>
      {message.actions.map((action, index) => {
        const go = linkOf(action)
        return (
          <p key={index} className="mt-1 text-sm">
            {go ? <TextButton onClick={go}>{action.label}</TextButton> : action.label}
          </p>
        )
      })}
    </div>
  )
}

const MESSAGES_SHOWN = 16

/** What was said and what Buddy did, newest day first. To read back, not to chat in. */
export function LogPage() {
  const messages = useQuery('chat.list', [], ['chat']).data
  const [shown, setShown] = useState(MESSAGES_SHOWN)
  const [asking, setAsking] = useState(false)
  const [clear] = useAction(() => call('chat.clear'))
  if (!messages) return null
  const today = toDay(Date.now())
  const days = new Map<string, ChatMessage[]>()
  for (const message of messages.slice(-shown)) {
    const day = toDay(message.createdAt)
    days.set(day, [...(days.get(day) ?? []), message])
  }
  return (
    <>
      {messages.length === 0 && <p className="text-ink-2">Nothing yet. Say “Hey Buddy” or click him, and it is written down here.</p>}
      {[...days].reverse().map(([day, said]) => (
        <Section key={day} title={dayLabel(day, today)}>
          <div className="-mt-3">
            {said.map((message) => (
              <Said key={message.id} message={message} />
            ))}
          </div>
        </Section>
      ))}
      <div className="mt-5 -ml-2 flex">
        {messages.length > shown && (
          <Button look="ghost" onClick={() => setShown(shown * 3)}>
            Further back
          </Button>
        )}
        {messages.length > 0 && (
          <Button look="danger" onClick={() => setAsking(true)}>
            Forget all of it
          </Button>
        )}
      </div>
      <Dictations />
      <ConfirmDialog
        title="Forget what we talked about?"
        open={asking}
        onClose={() => setAsking(false)}
        action="Forget all of it"
        onConfirm={() => void clear()}
      >
        Every word here is deleted, and this cannot be undone. Your tasks, projects, notes and what he remembers about you stay.
      </ConfirmDialog>
    </>
  )
}

const DICTATIONS_SHOWN = 5

function Dictations() {
  const today = toDay(Date.now())
  const dictations = useQuery('dictation.list', [], ['dictation']).data
  const [all, setAll] = useState(false)
  const [copy] = useAction(async ({ text }: Dictation) => {
    await navigator.clipboard.writeText(text)
    toast('Copied')
  })
  const [remove] = useAction((id: number) => call('dictation.remove', id))
  if (!dictations) return null
  return (
    <Section title="What you dictated">
      {dictations.length === 0 && <p className="text-ink-2">Dictated text is kept here, in case it landed in the wrong place.</p>}
      <ul>
        {dictations.slice(0, all ? undefined : DICTATIONS_SHOWN).map((dictation) => (
          <li key={dictation.id} className="flex items-start gap-1 border-b border-line py-2.5 last:border-0">
            <div className="min-w-0 flex-1">
              <p className="wrap-anywhere">{dictation.text}</p>
              <p className="text-sm text-ink-3">
                {[dictation.app && `Into ${dictation.app}`, dayLabel(toDay(dictation.createdAt), today), toClock(dictation.createdAt)]
                  .filter(Boolean)
                  .join(', ')}
              </p>
            </div>
            <IconButton icon={Copy} label="Copy" onClick={() => void copy(dictation)} />
            <IconButton icon={Trash2} label="Delete" onClick={() => void remove(dictation.id)} />
          </li>
        ))}
      </ul>
      {!all && dictations.length > DICTATIONS_SHOWN && (
        <Button look="ghost" className="-ml-2" onClick={() => setAll(true)}>
          Show all {dictations.length}
        </Button>
      )}
    </Section>
  )
}
