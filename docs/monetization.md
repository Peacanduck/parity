# How Parity makes money

Planned 12 December 2026, updated 13 December. Two rules hold throughout: the comparison and practice mode stay free, and every fee is shown before anyone signs.

| Way to earn | State |
|---|---|
| Free comparison, practice and real trades | Live |
| 10 price alerts instead of 3 for Seeker Genesis Token holders | Live |
| Parity's trade fee through Jupiter's referral program | Built, switched off |
| Parity Pro | Planned, not built |

## 1. Trade fee: built, switched off

Parity's own fee on real trades, collected through Jupiter's referral program. CONTEXT.md lists the steps to switch it on.

- Jupiter's order API accepts 50 to 255 basis points (0.5% to 2.55%), not less. Jupiter keeps 20%.
- At 0.5% on a $100 buy, Parity would earn $0.40 and Jupiter $0.10.
- Every issuer pays the same fee, so it never changes which one ranks cheapest.
- When it's on, the trade screen shows a "Parity fee" line before you sign, and the result screen mentions it.

## 2. Parity Pro: planned, not built

None of the Pro column exists yet. The Genesis Token column is live today.

| Feature | Free (live) | Seeker Genesis Token (live) | Pro (planned) |
|---|---|---|---|
| Comparison, practice, real trades | Yes | Yes | Yes |
| Price alerts | 3 | 10 | 25 |
| Issuer gap alerts: "Ondo's NVIDIA is now 0.4% cheaper per share than xStocks'" | No | No | Yes |
| Alerts checked against a live quote, not the CoinGecko average | No | No | Yes |
| Portfolio export (CSV) with cost per share | No | No | Yes |

Gap alerts are the feature only Parity can offer. They need comparisons run in the background, which cost Jupiter calls, so they should run on the server for a few watched assets rather than on every phone.

### How people would pay

- A monthly pass, paid in SKR or USDC inside the app: one transfer to Parity's wallet, signed in the user's wallet like any trade.
- No accounts. The API checks the transfer on-chain, then returns a signed pass (an HMAC, like today's order tokens) tied to the wallet and an end date. The phone stores it and sends it with Pro requests.
- Seeker Genesis Token holders get a discount or a free first month. Paying in SKR could cost less than paying in USDC, which supports SKR.
- Suggested price: about $3 a month. Test it before fixing it.

### To check before building

- The Solana dApp Store's rules on in-app crypto payments. We believe it doesn't require Google Play billing, but haven't confirmed it.
- Whether a bought pass needs a refund path.

## Order

1. Before the deadline: nothing new. The README says what is live, built and planned.
2. After submitting: switch on the trade fee once the referral account and its USDC, SOL and SKR token accounts exist.
3. Then Parity Pro: 25 alerts and SKR payment first, then gap alerts.
