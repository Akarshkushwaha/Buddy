import { call, useAction, useQuery } from '../../lib/api'
import { Button } from '../ui'

const useUpdate = () => useQuery('update.status', [], ['update']).data

/** Which version this is, and the way to a newer one. */
export function Update() {
  const update = useUpdate()
  const [look] = useAction(async () => void (await call('update.look')))
  const [install] = useAction(async () => void (await call('update.install')))
  if (!update) return null
  const { state, version, next, percent, problem } = update
  const says = {
    off: 'Only the installed app can update itself.',
    unknown: 'He looks for a new version every few hours.',
    looking: 'Looking for a new version...',
    latest: 'This is the newest version.',
    found: `Version ${next} is ready for you. He restarts once, and everything stays as it is.`,
    loading: `Downloading version ${next}: ${percent} %`,
    installing: 'Restarting...',
  }[state]
  return (
    <div className="py-2.5">
      <div className="flex items-center gap-4">
        <div className="mr-auto" role="status">
          <p className="font-semibold">Buddy {version}</p>
          <p className="mt-0.5 text-sm text-ink-2">{says}</p>
        </div>
        {next && state !== 'latest' ? (
          <Button look="solid" busy={state === 'loading' || state === 'installing'} disabled={state === 'looking'} onClick={() => void install()}>
            Update now
          </Button>
        ) : (
          state !== 'off' && (
            <Button busy={state === 'looking'} onClick={() => void look()}>
              Look now
            </Button>
          )
        )}
      </div>
      {problem && (
        <p role="alert" className="mt-1 text-sm text-late">
          {problem}
        </p>
      )}
    </div>
  )
}

/** On the first page of Settings, only while there is something to do. */
export function UpdateNews() {
  const next = useUpdate()?.next
  return next ? <Update /> : null
}
