import type { ReactNode } from 'react'
import { Button, Dialog } from '../ui'

/** For the few things that cannot be undone. */
export const ConfirmDialog = ({
  title,
  open,
  onClose,
  action,
  onConfirm,
  children,
}: {
  title: string
  open: boolean
  onClose: () => void
  action: string
  onConfirm: () => void
  children: ReactNode
}) => (
  <Dialog
    title={title}
    open={open}
    onClose={onClose}
    footer={
      <>
        <Button look="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          look="danger"
          onClick={() => {
            onClose()
            onConfirm()
          }}
        >
          {action}
        </Button>
      </>
    }
  >
    <p>{children}</p>
  </Dialog>
)
