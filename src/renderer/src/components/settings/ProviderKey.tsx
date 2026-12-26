import { type FormEvent, useState } from 'react'
import type { ProviderId } from '@shared/types'
import { call, useAction } from '../../lib/api'
import { Button, Field, TextInput } from '../ui'
import { ConfirmDialog } from './ConfirmDialog'
import { WebLink } from './WebLink'

export interface Provider {
  id: ProviderId
  name: string
  about: string
  keyPage: string
}

export const providers: Provider[] = [
  {
    id: 'sarvam',
    name: 'Sarvam',
    about: 'From India. He understands and speaks eleven languages with it, also mixed, as in Hinglish. Paid by use.',
    keyPage: 'https://indus.sarvam.ai/key-management',
  },
  {
    id: 'groq',
    name: 'Groq',
    about: 'Fast and free to start. It writes down what you say when there is no Sarvam key.',
    keyPage: 'https://console.groq.com/keys',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    about: 'From Google. Free to start, but on the free plan Google may learn from what you send.',
    keyPage: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'anthropic',
    name: 'Claude',
    about: 'From Anthropic. Paid by use.',
    keyPage: 'https://platform.claude.com/settings/keys',
  },
]

type Check = { ok: true } | { ok: false; reason: string } | null

/** Add, replace, remove and try out one provider's key. */
export function ProviderKey({ provider: { id, name, keyPage }, hasKey }: { provider: Provider; hasKey: boolean }) {
  const [entering, setEntering] = useState(false)
  const [key, setKey] = useState('')
  const [check, setCheck] = useState<Check>(null)
  const [removing, setRemoving] = useState(false)
  const [test, testing] = useAction(async () => {
    setCheck(null)
    try {
      await call('ai.test', id)
      setCheck({ ok: true })
    } catch (error) {
      setCheck({ ok: false, reason: (error as Error).message })
    }
  })
  const [save, saving] = useAction(async () => {
    await call('ai.setKey', id, key)
    setKey('')
    setEntering(false)
    void test()
  })
  const [remove] = useAction(async () => {
    await call('ai.setKey', id, '')
    setCheck(null)
  })

  if (entering || !hasKey) {
    return (
      <form
        className="py-2"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void save()
        }}
      >
        <Field
          label={hasKey ? `New ${name} key` : `${name} key`}
          hint={<WebLink url={keyPage}>Get a key at {new URL(keyPage).host}</WebLink>}
        >
          {(field) => (
            <div className="flex gap-2">
              <TextInput
                id={field}
                type="password"
                autoComplete="off"
                autoFocus={entering}
                placeholder="Paste it here"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                className="font-mono"
              />
              <Button type="submit" busy={saving} disabled={!key.trim()}>
                Save key
              </Button>
              {hasKey && (
                <Button look="ghost" onClick={() => setEntering(false)}>
                  Cancel
                </Button>
              )}
            </div>
          )}
        </Field>
      </form>
    )
  }
  return (
    <div className="py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto font-semibold">Key saved</span>
        <Button busy={testing} onClick={() => void test()}>
          Test
        </Button>
        <Button look="ghost" onClick={() => setEntering(true)}>
          Replace
        </Button>
        <Button look="ghost" onClick={() => setRemoving(true)}>
          Remove
        </Button>
      </div>
      <div role="status" className="text-sm">
        {check?.ok && <p className="text-done">{name} answered. The key works.</p>}
        {check?.ok === false && <p className="text-late">{check.reason}</p>}
      </div>
      <ConfirmDialog
        title={`Remove the ${name} key?`}
        open={removing}
        onClose={() => setRemoving(false)}
        action="Remove key"
        onConfirm={() => void remove()}
      >
        {id === 'sarvam' || id === 'groq' ? 'He understands what you say only with a Sarvam or Groq key. ' : ''}
        Buddy cannot show you the key again, so to undo this you would have to paste it again.
      </ConfirmDialog>
    </div>
  )
}
