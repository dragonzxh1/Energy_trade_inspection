export const REQUIRED_SOURCES = {
  us_ofac_sdn: 'US OFAC Specially Designated Nationals (SDN) List',
  us_ofac_cons: 'US OFAC Consolidated (non-SDN) List',
  eu_fsf: 'EU Financial Sanctions Files (FSF)',
  un_sc_sanctions: 'UN Security Council Consolidated Sanctions',
}

export const SCREENING_SUBJECT_SCHEMAS = {
  company: ['Company', 'LegalEntity', 'Organization', 'PublicBody'],
  vessel: ['Vessel'],
  person: ['Person'],
}

// Four daily sources; allow one missed processing window before requiring review.
export const MAX_SOURCE_AGE_MS = 36 * 60 * 60 * 1000

// Membership checked in the pinned aggregate. See docs/sanctions-source-quality.md.
export const SOURCE_CONTROL_IDS = {
  us_ofac_cons: 'NK-28ZcFDmHBF9L3WkDBBwH6H',
  eu_fsf: 'NK-226GXBdQ5p6NjgrTpTQNVW',
  un_sc_sanctions: 'NK-2Qo8ydZ5zPR5Se5GidfVsG',
}

export function parseSdnControlImos(value = process.env.OPENSANCTIONS_SDN_CONTROL_IMOS) {
  const codes = (value ?? '9251951,9569671').split(',').map(code => code.trim())
  if (!codes.every(code => /^\d{7}$/.test(code))) throw new Error('Invalid SDN IMO controls')
  return [...new Set(codes.map(code => 'IMO' + code))]
}

// Source-specific review thresholds for a single delivery (absolute floors 5 / 2).
// EU FSF count change is 30%: Council Implementing Regulation (EU) 2026/2281
// (2026-10-12) added 1,569 listings at once (+24.5%), reviewed 2026-12-18.
export const SOURCE_LIMITS = {
  us_ofac_sdn:     { countChange: 0.05, removals: 0.01, screenableShare: 0.930 },
  us_ofac_cons:    { countChange: 0.05, removals: 0.01, screenableShare: 0.675 },
  eu_fsf:          { countChange: 0.30, removals: 0.05, screenableShare: 1 },
  un_sc_sanctions: { countChange: 0.05, removals: 0.01, screenableShare: 1 },
}
