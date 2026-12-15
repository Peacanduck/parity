# Reference

Facts to look up. Outside facts were checked on 11 December 2026.

## Price formula

```
price per share = USD paid / (tokens received × shares per token)
```

| Input | Source |
|---|---|
| Tokens received | Jupiter `GET /swap/v2/order` without a `taker` (quote only) |
| Shares per token | The mint's `scaledUiAmountConfig`: `newMultiplier` once `newMultiplierEffectiveTimestamp` has passed, otherwise `multiplier`. No config means 1. |
| Metals | Ounces per token. VNX gold is per gram, so 1 / 31.1034768. |
| Reference | CoinGecko `/rwas/{id}`, `tokenized_market_data.current_price` |

Code: `packages/core/src/price.ts`.

### Row status

| Status | Meaning | Ranked |
|---|---|---|
| `tradable` | Live quote within 5% of the reference | Yes |
| `unverified` | More than 5% away, or no reference | No |
| `not_comparable` | Pre-IPO token with its own units | No |
| `no_quote` | No route at this size | No |
| `paused` | Issuer paused the mint | No |
| `approval_required` | New accounts start frozen until the issuer approves (Securitize) | No |

## Parity API

Live at https://parityapp.pydigital.xyz. The domain is attached in the Cloudflare dashboard, not in `wrangler.jsonc`.

Errors look like `{ "error": { "code", "message" } }`, and `message` is written for users.

| Route | Input | Returns |
|---|---|---|
| `GET /.well-known/assetlinks.json` | | Lets wallets verify the Android app. Lists the release key's fingerprint, so dev builds still show as unverified. |
| `GET /v1/assets` | | Every asset with a Solana token |
| `GET /v1/assets/:id` | | Price, 24h stats, issuers' tokens |
| `GET /v1/assets/:id/chart` | `days`: 1, 7, 30 or 365 | Up to 150 price points |
| `GET /v1/assets/:id/compare` | `side`, and `usd` or (selling only) `units` | Ranked issuers with Jupiter's fee (`feeBps`), plus whether each can be traded from the caller's region |
| `GET /v1/portfolio/:wallet` | | Positions grouped by stock, and USDC, SOL and SKR balances |
| `POST /v1/order` | `taker`, `mint`, `side`, `payWith`, and `usd` (buy) or `tokenAmountRaw` (sell) | Unsigned transaction, `orderToken`, `feeBps`, and `networkFeeSol` (0 when Jupiter pays). Refuses wallets that can't pay. |
| `POST /v1/execute` | `signedTransaction`, `requestId`, `orderToken` | Jupiter's result |
| `POST /v1/practice/quote` | `wallet`, `mint`, `side`, and `usd` or (selling only) `units` | Quote, message to sign, `token` |
| `POST /v1/practice/confirm` | `quote`, `token`, `signature` | Confirmed practice fill |

`orderToken` and `token` are HMACs, so only orders and quotes issued by this API are accepted.

### Settings

| Name | Needed | Notes |
|---|---|---|
| `COIN_GECKO_API` | Yes | Pro key, sent as `x-cg-pro-api-key` |
| `SOLANA_RPC_URL` | Yes | Must accept Cloudflare Workers and wallet-balance lookups, for example Helius |
| `QUOTE_SIGNING_SECRET` | Yes | At least 32 random characters |
| `JUPITER_API_KEY` | For real use | Without it, about one quote every two seconds |
| `JUPITER_REFERRAL_ACCOUNT` | No | Parity's referral account from referral.jup.ag. With `PARITY_FEE_BPS`, turns on Parity's fee. |
| `PARITY_FEE_BPS` | No | Parity's fee in basis points, 50 to 255 (Jupiter's limits). Anything else switches the fee off. |
| `EXPO_PUBLIC_API_URL` | No | Overrides the app's API address. Without it, dev builds use localhost and release builds use the live API. Public, so never a key. |

### Limits

| What | Value |
|---|---|
| CoinGecko, our key | 500 calls a minute, 500,000 a month |
| Jupiter, free key | 1 call a second on a 60-second window, shared by all users |
| Jupiter calls per comparison | One per tradable issuer, usually 3. A practice quote makes one. |
| Our limits per visitor | 120 requests a minute to `/v1`, 30 Jupiter calls a minute (cached quotes are free), 10 trades a minute to `/v1/execute`. A visitor is an IPv4 address or an IPv6 /64. |
| Our budgets per Cloudflare location | 40 Jupiter quote calls a minute, which leaves room for real orders, and 300 CoinGecko calls a minute. Spent: quotes answer `quotes_busy`, market data `market_data_unavailable`. |
| Rate limits in general | Cloudflare keeps counters per location and applies them loosely: in a live test the old 30-a-minute limit began after about 45. |
| Order token lifetime | 5 minutes. `/v1/execute` only sends a transaction signed by the wallet the order was built for, and checks the region again. The transaction itself may differ, because wallets can edit it before signing. |
| Token accounts per wallet | 5,000. Above that, the portfolio answers `too_many_accounts`. |
| Trade size | $1 to $10,000 |
| Practice quote lifetime | 2 minutes |
| Price move that cancels a real buy | 1% worse than shown |

| Cached | Seconds |
|---|---|
| Quotes | 10 |
| SOL price | 30 |
| Asset list (asset pages and reference prices come from it), pool data, mint data | 60 |
| Charts | 120 |

The asset list, charts and the SOL price are also kept in the Cache API, which every isolate in a Cloudflare location shares. Everything else is cached per isolate, with up to 500 entries of each kind, so a flood of one kind can't push out another.

## CoinGecko endpoints used

Base: `https://pro-api.coingecko.com/api/v3`

| Endpoint | Used for |
|---|---|
| `/rwas/markets` | Discover list, portfolio prices, registry |
| `/rwas/{id}` | Asset page, reference price, registry |
| `/rwas/{id}/market_chart` | Price history |
| `/onchain/simple/networks/solana/token_price/{mints}` | Pool liquidity and volume, SKR and pre-IPO prices |
| `/simple/price` | SOL price |

Credit, per the [attribution guide](https://brand.coingecko.com/resources/attribution-guide):
- "Data provided by Coingecko", linked to https://www.coingecko.com
- "On-chain data provided by GeckoTerminal", linked to https://www.geckoterminal.com

## Solana addresses (mainnet)

| What | Address |
|---|---|
| USDC | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| Wrapped SOL | `So11111111111111111111111111111111111111112` |
| SKR | `SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3` |
| Seeker Genesis Token group | `GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te` |
| Token program | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` |
| Token-2022 program | `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb` |
| NVIDIA xStock, handy for testing | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` |

## Regions

The full lists are in `packages/core/src/regions.ts`.

| Party | Excludes | Source |
|---|---|---|
| Jupiter, every swap | US, Singapore, and sanctioned places. Its "Republic of China" is ambiguous, so China and Taiwan are both blocked. | [Terms](https://developers.jup.ag/docs/legal/terms-of-use.md) |
| Ondo | US, Canada, and others. Also the EEA, UK, Switzerland, Hong Kong, Singapore, Malaysia and Brazil, which are for professional investors only. | [Eligibility](https://docs.ondo.finance/ondo-global-markets/eligibility) |
| xStocks | US, UK, and others | [Restricted countries](https://assets.backed.fi/legal-documentation/restricted-countries) |
| Backpack | US, UK, UAE, Japan, EU. Canada and New Zealand are not served yet. | [Eligibility](https://support.backpack.exchange/backpack-securities/eligibility-and-access.md) |
| Everyone else | Practice only until their terms are reviewed | |

## App links for testing

```
parity://asset/sandisk
parity://trade/nvidia?mint=<mint>&side=buy&usd=100
parity://trade/nvidia?side=sell&usd=10&alertPrice=131&alertTarget=130   # as an alert opens it: no mint
parity://alerts
parity://portfolio
exp+parity://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081
```

Test wallet: `fakewallet-v1-release.apk` from the [Mobile Wallet Adapter releases](https://github.com/solana-mobile/mobile-wallet-adapter/releases).

## Outside docs

- [Hackathon listing, Seeker track](https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data/)
- [CoinGecko RWA endpoints](https://docs.coingecko.com/reference/rwa-overview.md)
- [Jupiter: order and execute](https://developers.jup.ag/docs/swap/order-and-execute.md) and [rate limits](https://developers.jup.ag/docs/portal/rate-limits.md)
- [Solana Mobile docs](https://docs.solanamobile.com), [Seeker Connect](https://docs.solanamobile.com/solana-mobile-stack/seeker-connect.md), [Genesis Token](https://docs.solanamobile.com/solana-mobile-stack/seeker-genesis-token.md), [SKR](https://docs.solanamobile.com/solana-mobile-stack/skr.md)
- [dApp Store submission](https://docs.solanamobile.com/dapp-store/submit-new-app.md)
- [xStocks dividends and splits](https://docs.xstocks.fi/docs/dividends-and-stock-splits)
