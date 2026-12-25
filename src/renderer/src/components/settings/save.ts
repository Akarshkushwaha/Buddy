import type { Settings } from '@shared/types'
import { call } from '../../lib/api'
import { toast } from '../../lib/toast'

/** Saves a setting the moment it changes. Resolves to false, after saying why, when that failed. */
export const saveSettings = (patch: Partial<Settings>): Promise<boolean> =>
  call('settings.set', patch).then(
    () => true,
    (error: Error) => {
      toast(error.message, { tone: 'error' })
      return false
    },
  )
