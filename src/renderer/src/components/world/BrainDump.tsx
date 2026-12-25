import { useState } from 'react'
import type { CaptureResult } from '@shared/types'
import { call, useAction } from '../../lib/api'
import { CaptureResults, captureSummary, hasAny, undoCapture } from '../notes/CaptureResults'
import { Button, TextArea, TextButton } from '../ui'
import { MicButton } from '../voice/MicButton'

/** Everything on someone's mind in one go, sorted into tasks, projects and notes. `onSorted` leads on from the result. */
export function BrainDump({ onBusy, onSorted }: { onBusy?: (busy: boolean) => void; onSorted?: () => void }) {
  const [text, setText] = useState('')
  const [result, setResult] = useState<CaptureResult | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [sort, sorting] = useAction(async () => {
    setProblem(null)
    onBusy?.(true)
    try {
      setResult(await call('capture.run', text))
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      onBusy?.(false)
    }
  })
  const [undo, undoing] = useAction(async () => {
    if (result) await undoCapture(result)
    setResult(null)
  })
  const [keep, keeping] = useAction(async () => {
    await call('notes.create', { title: 'Everything on my mind', markdown: text })
    setProblem(null)
    setText('')
    onSorted?.()
  })

  if (result) {
    return (
      <div role="status">
        {hasAny(result) ? (
          <>
            <p className="font-semibold">{captureSummary(result)}</p>
            <div className="max-h-[38vh] overflow-y-auto">
              <CaptureResults result={result} />
            </div>
          </>
        ) : (
          <p>I found nothing to keep in that. Say a bit more, such as what has to be done and by when.</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {onSorted && hasAny(result) && (
            <Button look="solid" onClick={onSorted}>
              Looks right
            </Button>
          )}
          <Button busy={undoing} onClick={() => void undo()}>
            {hasAny(result) ? 'Undo and change the text' : 'Change the text'}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <>
      <TextArea
        aria-label="Everything on your mind"
        autoFocus
        rows={6}
        disabled={sorting}
        placeholder={'Finish the refund flow by Tuesday, then record the demo\nThesis draft goes to my supervisor on 6 January\nPay the electricity bill tomorrow'}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="mt-3 flex items-center gap-2">
        <Button look="solid" busy={sorting} disabled={!text.trim()} onClick={() => void sort()}>
          Sort it for me
        </Button>
        {!sorting && (
          <MicButton onText={(spoken) => setText((typed) => [typed.trimEnd(), spoken].filter(Boolean).join('\n'))} onError={setProblem} />
        )}
        {sorting && (
          <p role="status" className="text-sm text-ink-2">
            Looking for tasks, projects and dates. This can take up to 20 seconds.
          </p>
        )}
      </div>
      {problem && (
        <div role="alert" className="mt-3 text-sm">
          <p className="text-late">{problem}</p>
          {text.trim() && (
            <p className="mt-1 text-ink-2">
              Your text is still here. Try again, or{' '}
              <TextButton disabled={keeping} onClick={() => void keep()}>
                keep it as a note
              </TextButton>
              .
            </p>
          )}
        </div>
      )}
    </>
  )
}
