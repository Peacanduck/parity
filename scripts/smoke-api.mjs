// Calls every read route of a running API and prints what a person would see. Signs and sends nothing.
// Run: node scripts/smoke-api.mjs [baseUrl]
const base = process.argv[2] ?? 'http://127.0.0.1:8787'
const get = async (path, init) => {
  const started = Date.now()
  const response = await fetch(base + path, init)
  return { status: response.status, ms: Date.now() - started, body: await response.json() }
}
const post = (path, body) =>
  get(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const WALLET = 'S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS' // a public issuer wallet, read-only

const links = await get('/.well-known/assetlinks.json')
console.log('app link', links.status, links.body[0]?.target?.package_name)
const list = await get('/v1/assets')
console.log('assets', list.status, list.ms + 'ms', list.body.assets?.length, list.body.assets?.[0])
const detail = await get('/v1/assets/nvidia')
console.log('detail', detail.status, detail.body.price, detail.body.solanaIssuers)
for (const days of [1, 7, 30, 365]) {
  const chart = await get(`/v1/assets/nvidia/chart?days=${days}`)
  console.log('chart', days, chart.status, chart.body.points?.length)
}
for (const [id, side] of [
  ['sandisk', 'buy'],
  ['sandisk', 'sell'],
  ['gold', 'buy'],
  ['openai-pre-ipo', 'buy'],
]) {
  const { status, ms, body } = await get(`/v1/assets/${id}/compare?usd=100&side=${side}`)
  console.log(`\n${id} ${side}`, status, ms + 'ms', 'ref', body.referencePrice, body.error ?? '')
  for (const r of body.rows ?? []) {
    const access = body.access[r.mint]
    console.log(
      r.mint === body.bestMint ? ' *' : '  ',
      r.issuerName.padEnd(22),
      r.status.padEnd(17),
      'token',
      r.pricePerToken?.toFixed(2),
      'share',
      r.truePrice?.toFixed(2),
      'units',
      r.unitsPerToken,
      'prem',
      r.premiumPct?.toFixed(2),
      r.router,
      access.allowed || access.reason,
    )
  }
}
const folio = await get(`/v1/portfolio/${WALLET}`)
console.log('\nportfolio', folio.status, folio.ms + 'ms', folio.body.error ?? '', folio.body.totalUsd, folio.body.cash)
console.log(folio.body.positions?.slice(0, 2).map((p) => [p.symbol, p.units, p.valueUsd, p.holdings.length]))
const mint = detail.body.tokens.find((t) => t.issuerId === 'xstocks-ecosystem').mint
const practice = await post('/v1/practice/quote', { wallet: WALLET, mint, side: 'buy', usd: 100 })
console.log('\npractice', practice.status, '\n' + (practice.body.message ?? JSON.stringify(practice.body)))
for (const [path, label] of [
  ['/v1/assets/nope', 'unknown asset'],
  ['/v1/assets/nvidia/compare?usd=0', 'bad amount'],
  ['/v1/portfolio/abc', 'bad wallet'],
]) {
  const r = await get(path)
  console.log(label, r.status, r.body.error?.message)
}
