import type { SanctionsSnapshot } from '@/lib/trade-check-status'
import { readAcceptedSnapshot } from '../../../scripts/lib/accepted-sanctions-snapshot.mjs'
import { db } from './db'

export async function getSanctionsSnapshot(): Promise<SanctionsSnapshot> {
  try {
    return await readAcceptedSnapshot(db)
  } catch {
    return { status: 'unavailable' }
  }
}

export async function finishSanctionsSnapshot(before: SanctionsSnapshot): Promise<SanctionsSnapshot> {
  const after = await getSanctionsSnapshot()
  return before.acceptedAt === after.acceptedAt && before.status === after.status ? after : { status: 'unavailable' }
}
