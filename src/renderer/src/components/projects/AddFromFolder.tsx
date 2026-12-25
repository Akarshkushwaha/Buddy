import { useState } from 'react'
import type { FoundRepo } from '@shared/types'
import { useAction } from '../../lib/api'
import { Button, Dialog } from '../ui'
import { addRepos, RepoChoice } from './RepoChoice'
import { plural } from './words'

export function AddFromFolder({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [picked, setPicked] = useState<FoundRepo[]>([])
  const close = () => {
    onClose()
    setPicked([])
  }
  const [add, adding] = useAction(async () => {
    await addRepos(picked)
    close()
  })
  return (
    <Dialog
      title="Add from your projects folder"
      open={open}
      onClose={close}
      footer={
        <>
          <Button look="ghost" onClick={close}>
            Cancel
          </Button>
          <Button look="solid" busy={adding} disabled={picked.length === 0} onClick={() => void add()}>
            {picked.length > 0 ? `Add ${plural(picked.length, 'project')}` : 'Add projects'}
          </Button>
        </>
      }
    >
      <RepoChoice picked={picked} onPick={setPicked} />
    </Dialog>
  )
}
