import type { EntityType } from './types'

export function profilePath(type: EntityType, entity: { id: string; slug?: string | null; imo?: string | null }) {
  const key = type === 'vessel' ? entity.imo || entity.id : type === 'terminal' ? entity.id : entity.slug || entity.id
  return '/' + type + '/' + encodeURIComponent(key)
}

/** Shared by the public lookup, paid reports and monitoring. */
export function displayHost(domain: string) {
  return domain.replaceAll('.', '[.]')
}

export type NoticeKind = 'storage' | 'directory' | 'fuel'
export type NoticeBasis = 'host' | 'official' | 'name'

export type NoticeRef = {
  kind: NoticeKind
  key: string
  label: string
  /** Display only. Host names stay disconnected outside internal navigation. */
  host: string | null
  basis: NoticeBasis
  synced: string
}
export type FeedHealth = {
  kind: NoticeKind
  synced: string | null
  state: 'current' | 'missing' | 'failed' | 'stale'
}
export type IndustryResult = {
  status: 'domain_match' | 'review' | 'clear' | 'incomplete' | 'invalid'
  incomplete?: boolean
  truncated?: boolean
  directory?: boolean
  conflict?: boolean
  records?: NoticeRef[]
  feeds?: FeedHealth[]
  synced?: string | null
}

export const noticeLabels = {
  storage: ['Storage warnings', '仓储警示'],
  directory: ['Operator directory', '运营商目录'],
  fuel: ['Fuel notices', '燃料警示'],
}

export const storageCases = [
  { entry: 'Alpha', warning: 'alpha-terminals.com', operator: 'Alpha Terminals BV', official: 'alphaterminals.nl' },
  { entry: 'Alpheus Shipping bv', warning: 'alpheusshippingbv.com', operator: 'Deen Shipping', official: 'deenshipping.com' },
]

/** Match the whole host. A subdomain must never inherit the parent's warning. */
export function bareHost(value?: string | null): string | null {
  if (!value || value.length > 260) return null
  const host = value.trim().toLowerCase().replaceAll('[.]', '.').replace(/\.$/, '').replace(/^www\./, '')
  return host.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(host) ? host : null
}

/** Do not persist or forward a mailbox, path, credentials or query string. */
export function inputHost(value: string): string | null {
  const raw = value.trim()
  if (!raw || raw.length > 2048 || /[\s\\]/.test(raw)) return null
  const email = /^[^@/:?#]+@([^@/:?#]+)$/.exec(raw)
  if (email) return bareHost(email[1])
  const authority = raw.replace(/^(?:https?:)?\/\//i, '').split(/[/?#]/, 1)[0]
  const match = /^([^@:]+)(?::([0-9]{1,5}))?$/.exec(authority)
  if (!match || (match[2] && (+match[2] < 1 || +match[2] > 65535))) return null
  return bareHost(match[1])
}

// URL paths, credentials and incomplete contact details must not be sent
// to the company registry fallback, even when the host itself is invalid.
export function looksLikeContact(value: string) {
  return /[@\\?#]|\/\/|^[a-z][a-z\d+.-]*:|\.[a-z]{2,}\.?[/:]/i.test(value.trim())
}

export function catalogPath(kind: NoticeKind, zh = false) {
  return (zh ? '/zh' : '') + (kind === 'fuel' ? '/blacklist/fuel' :
    kind === 'directory' ? '/blacklist/storage/directory' : '/blacklist/storage')
}

export function noticePath(ref: NoticeRef, zh = false) {
  const base = catalogPath(ref.kind, zh)
  const host = bareHost(ref.host)
  return base + (ref.kind !== 'fuel' && host ? '/' + host : '/notice/' + ref.key)
}

export function utcStamp(value?: string | Date | null) {
  const date = value ? new Date(value) : null
  return date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0,16).replace('T', ' ') + ' UTC' : '—'
}

export type NoticeFilter = 'all' | 'host' | 'name' | 'conflict'
export interface CatalogPage {
  lookup?: IndustryResult
  kind: NoticeKind
  filter: NoticeFilter
  page: number
  limit: number
  total: number
  available: number
  hosts: number
  feeds: FeedHealth[]
  rows: (NoticeRef & { conflict: boolean })[]
}
