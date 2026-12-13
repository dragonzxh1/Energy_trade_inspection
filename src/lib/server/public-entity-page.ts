import { cache } from 'react'
import { getEntityByKey } from './repository'

// Layout, metadata and page share the same request-scoped lookup.
export const publicEntityForPage = cache(getEntityByKey)
