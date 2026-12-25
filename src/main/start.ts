import { failed } from './errors'

// Loaded second, so that a missing library or an error in any other file is already caught.
import('./index').catch(failed)
