import type { ReactNode } from 'react'
import { call } from '../../lib/api'
import { TextButton } from '../ui'

/** Opens a page in the browser, not in this window. */
export const WebLink = ({ url, children }: { url: string; children: ReactNode }) => (
  <TextButton title={url} onClick={() => void call('app.openExternal', url)}>
    {children}
  </TextButton>
)
