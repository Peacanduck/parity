/**
 * Where real trading is offered. Practice mode is available everywhere.
 *
 * Transcribed on 11 Dec 2026 from each party's own terms. This is a good-faith filter,
 * not legal advice, and it errs towards blocking wherever a source is ambiguous.
 *
 * Jupiter:  https://developers.jup.ag/docs/legal/terms-of-use.md
 * Ondo:     https://docs.ondo.finance/ondo-global-markets/eligibility
 * xStocks:  https://assets.backed.fi/legal-documentation/restricted-countries
 * Backpack: https://support.backpack.exchange/backpack-securities/eligibility-and-access.md
 */

const US_AND_TERRITORIES = ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM']
const EEA = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
  'IS',
  'LI',
  'NO',
]

/**
 * Applies to every swap. Jupiter names "the Republic of China" without saying which
 * jurisdiction it means, so both CN and TW are blocked. Its terms also cover anywhere under
 * US, UK or EU sanctions, hence RU, BY, VE and AF.
 */
const JUPITER = new Set([
  ...US_AND_TERRITORIES,
  'CN',
  'TW',
  'SG',
  'MM',
  'CI',
  'CU',
  'CD',
  'IR',
  'IQ',
  'LY',
  'ML',
  'NI',
  'KP',
  'SO',
  'SD',
  'SY',
  'YE',
  'ZW',
  'RU',
  'BY',
  'VE',
  'AF',
])

/** ISO 3166-2:UA. Crimea, Sevastopol, Donetsk, Luhansk, Zaporizhzhia, Kherson. */
const UA_BLOCKED_REGIONS = new Set(['43', '40', '14', '09', '23', '65'])

const ISSUERS: Record<string, Set<string>> = {
  // Second line: open only to professional investors, which the app cannot verify.
  'ondo-tokenized-assets': new Set([
    'AF',
    'BY',
    'CA',
    'CU',
    'KP',
    'IR',
    'LY',
    'MM',
    'RU',
    'SO',
    'SS',
    'SD',
    'SY',
    'VE',
    'BR',
    'HK',
    'MY',
    'SG',
    'CH',
    'GB',
    ...EEA,
  ]),
  'xstocks-ecosystem': new Set([
    'IR',
    'KP',
    'SY',
    'AF',
    'BY',
    'CF',
    'CD',
    'CU',
    'ET',
    'HT',
    'IQ',
    'LB',
    'LY',
    'ML',
    'MZ',
    'MM',
    'NI',
    'NG',
    'PH',
    'RU',
    'SO',
    'SS',
    'SD',
    'VE',
    'YE',
    'ZW',
    'GB',
  ]),
  // CA and NZ are listed by Backpack as not served yet.
  'backpack-securities-ecosystem': new Set(['GB', 'AE', 'JP', 'KP', 'IR', 'CU', 'CA', 'NZ', ...EEA]),
}

export interface Region {
  /** ISO 3166-1 alpha-2, or null when unknown. */
  country: string | null
  /** ISO 3166-2 subdivision without the country prefix, or null when unknown. */
  subdivision: string | null
}

export type TradeAccess =
  | { allowed: true }
  | { allowed: false; reason: 'unknown_region' | 'region_blocked' | 'issuer_region_blocked' | 'issuer_not_reviewed' }

export function tradeAccess(region: Region, issuerId: string): TradeAccess {
  const country = region.country?.toUpperCase() ?? null
  // XX and T1 are Cloudflare's codes for "unknown" and Tor.
  if (!country || country === 'XX' || country === 'T1') return { allowed: false, reason: 'unknown_region' }
  if (JUPITER.has(country)) return { allowed: false, reason: 'region_blocked' }
  if (country === 'UA' && (!region.subdivision || UA_BLOCKED_REGIONS.has(region.subdivision))) {
    return { allowed: false, reason: 'region_blocked' }
  }
  const blocked = ISSUERS[issuerId]
  if (!blocked) return { allowed: false, reason: 'issuer_not_reviewed' }
  if (blocked.has(country)) return { allowed: false, reason: 'issuer_region_blocked' }
  return { allowed: true }
}

export const TRADE_ACCESS_MESSAGE: Record<Exclude<TradeAccess, { allowed: true }>['reason'], string> = {
  unknown_region: "We couldn't tell which country you're in, so only practice trades are available.",
  region_blocked: "Real trading isn't available in your region. You can still make practice trades.",
  issuer_region_blocked: "This issuer doesn't offer its tokens in your region. You can still make practice trades.",
  issuer_not_reviewed: 'This token is practice-only in Parity for now.',
}
