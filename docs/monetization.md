# How Parity makes money

Planned 12 December 2026. Nothing here is live yet. Two rules hold throughout: the comparison and practice mode stay free, and every fee is shown before anyone signs.

## 1. Trade fee (built, switched off)

Parity's own fee on real trades, collected through Jupiter's referral program. See CONTEXT.md for how to switch it on.

- Jupiter's order API accepts 50 to 255 basis points (0.5% to 2.55%), not less. Jupiter keeps 20%.
- At 0.5% on a $100 buy, Parity earns $0.40 and Jupiter $0.10.
- Every issuer pays the same fee, so it never changes which one ranks cheapest.

## 2. Parity Pro: paid extras for heavy users

### What it would include

| Feature | Free | Seeker Genesis Token | Pro |
|---|---|---|---|
| Comparison, practice, real trades | Yes | Yes | Yes |
| Price alerts | 3 | 10 | 25 |
| Issuer gap alerts: "Ondo's NVIDIA is now 0.4% cheaper per share than xStocks'" | No | No | Yes |
| Alerts checked against a live quote, not the CoinGecko average | No | No | Yes |
| Portfolio export (CSV) with cost per share | No | No | Yes |

Gap alerts are the feature only Parity can offer. They need comparisons run in the background, which cost Jupiter calls. So they should run on the server for a few watched assets, not on every phone.

### How people pay

- A monthly pass, paid in SKR or USDC inside the app: one transfer to Parity's wallet, signed in the user's wallet like any trade.
- No accounts. The API checks the transfer on-chain, then returns a signed pass (an HMAC, like today's order tokens) tied to the wallet and an end date. The phone stores it and sends it with Pro requests.
- Seeker Genesis Token holders get a discount or a free first month. Paying in SKR could cost less than paying in USDC, which supports SKR.
- Suggested price: about $3 a month. Test it before fixing it.

### To check first

- The Solana dApp Store's rules on in-app crypto payments. We believe it doesn't require Google Play billing, but haven't confirmed it.
- Whether "pass bought" needs a refund path.

## 3. Paid API with x402

### What it sells

Parity's own results: each issuer's price per real share, from a live quote and the token's on-chain multiplier. Wallets, trading bots and AI agents could use it without building the unit maths themselves.

| Endpoint | Returns | Our cost per call | Suggested price |
|---|---|---|---|
| `GET /x402/v1/units/:mint` | Shares per token for a mint, from its on-chain multiplier | One RPC call (cached) | $0.001 |
| `GET /x402/v1/compare/:asset` | Ranked issuers per share, as the app shows them | About 3 Jupiter quotes | $0.005 |
| `GET /x402/v1/gaps` | Assets where issuers differ most per share, refreshed on a schedule | Precomputed | $0.01 |

### How x402 works here

- A request without payment gets `402 Payment Required`, with what to pay in the `PAYMENT-REQUIRED` header.
- The caller pays in USDC on Solana and retries with a `PAYMENT-SIGNATURE` header. A facilitator verifies and settles the payment, and the response carries a `PAYMENT-RESPONSE` receipt.
- Network `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`, USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`. Paid to Parity's own wallet.
- Packages: `@x402/hono`, `@x402/core`, `@x402/svm`. Callers use `@x402/fetch` or `@x402/mcp`.
- Facilitator: Coinbase's CDP facilitator, free for the first 1,000 settlements a month and then $0.001 each. It needs a CDP API key (a Worker secret). PayAI is an alternative. The free x402.org facilitator only works on devnet.

Sources: docs.x402.org (network support, seller quickstart), docs.cdp.coinbase.com/x402, github.com/coinbase/x402. Checked 12 December 2026.

### Risks to settle first

- **Data terms.** The reference price comes from CoinGecko, and quotes from Jupiter. Reselling either may break their API terms. The paid API should return only Parity's derived numbers unless their terms allow more. Read both before launch.
- **Jupiter's limit.** The free key allows one call a second, shared with app users. A paid API needs Jupiter's paid plan and strict caching, or app users get "quotes are busy".
- **Workers.** The x402 docs show Node servers. Try `@x402/hono` on a Worker against devnet before promising anything.

## Order

1. Before the deadline: nothing new. Mention the business model in the README and the video.
2. After submitting: an x402 spike on devnet, with `/x402/v1/units/:mint` behind payment on a Worker.
3. Then, if the data terms allow it, the paid API on mainnet.
4. Then Parity Pro, starting with 25 alerts and SKR payment, then gap alerts.
