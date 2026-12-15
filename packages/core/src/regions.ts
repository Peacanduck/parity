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

/**
 * Every ISO 3166-1 alpha-2 country, plus XK (Kosovo), which Cloudflare also sends. Any other code, such as an old
 * proxy or continent code, is treated as unknown: when a source is unclear, block.
 */
// prettier-ignore
export const KNOWN_COUNTRIES: ReadonlySet<string> = new Set([
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ', 'BA', 'BB',
  'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS', 'BT', 'BV', 'BW', 'BY',
  'BZ', 'CA', 'CC', 'CD', 'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM', 'CN', 'CO', 'CR', 'CU', 'CV', 'CW', 'CX',
  'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ', 'EC', 'EE', 'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK',
  'FM', 'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF', 'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GS',
  'GT', 'GU', 'GW', 'GY', 'HK', 'HM', 'HN', 'HR', 'HT', 'HU', 'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR',
  'IS', 'IT', 'JE', 'JM', 'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY', 'KZ', 'LA',
  'LB', 'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME', 'MF', 'MG', 'MH', 'MK',
  'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA', 'NC', 'NE',
  'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ', 'OM', 'PA', 'PE', 'PF', 'PG', 'PH', 'PK', 'PL', 'PM',
  'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS', 'RU', 'RW', 'SA', 'SB', 'SC', 'SD', 'SE', 'SG',
  'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS', 'ST', 'SV', 'SX', 'SY', 'SZ', 'TC', 'TD', 'TF',
  'TG', 'TH', 'TJ', 'TK', 'TL', 'TM', 'TN', 'TO', 'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'UM', 'US', 'UY',
  'UZ', 'VA', 'VC', 'VE', 'VG', 'VI', 'VN', 'VU', 'WF', 'WS', 'YE', 'YT', 'ZA', 'ZM', 'ZW',
  'XK',
])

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
  // Cloudflare sends XX for unknown and T1 for Tor. Neither is a country, so both land here.
  if (!country || !KNOWN_COUNTRIES.has(country)) return { allowed: false, reason: 'unknown_region' }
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
