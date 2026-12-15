# Context

What Parity is, why it works the way it does, and what is left. Last updated 15 December 2026.

## The problem

The same stock is sold on Solana by several issuers, such as xStocks, Ondo and Backpack. Their listed prices can't be compared, because one token is not always one share. Splits and reinvested dividends change how many shares a token holds.

SanDisk after its 8-for-1 split, checked live on 11 December 2026:

| Issuer | Listed pool price | Shares per token | Price per share, $100 quote |
|---|---|---|---|
| xStocks | $694.23 | 8 | $86.76 |
| Ondo | $1,298.83 | 8 | $86.68 |
| Backpack | $86.74 | 8 | $86.67 |

Of the 786 tokenized stocks, ETFs and commodities we found on Solana, 251 have two or more issuers.

## The product

Pick a stock, ETF or metal. See every issuer's token priced per real share. Buy the best one with one wallet approval.

It is for people outside the US who already use a Solana wallet and want stock exposure without working out which token is the fair deal.

## The hackathon

- CoinGecko's Long Tail hackathon, Seeker Mobile Apps track. One project may enter one track.
- Deadline: 15 December 2026, 23:59 UTC, according to secondary sources. **Not confirmed on the official listing.**
- Judged on usefulness, use of CoinGecko data, execution, Solana integration, and design and demo. Judges install the APK and run connect and sign themselves.
- Bonus points for SKR, the Seeker Genesis Token, and being ready for the dApp Store.
- New project, started 11 December 2026 from the official `expo-kit-wallet` template.

### Required to submit

- [x] Public GitHub repo: https://github.com/Peacanduck/parity
- [x] Installable APK linked from the README (GitHub release v1.0.0)
- [x] Demo video, 3 minutes at most, showing the wallet flow: https://youtu.be/CMr-plHvVq8 (unlisted, 2:05, captions, no voice-over)
- [x] README with setup steps, "How Coingecko API is used", "How Solana Mobile is used", and 2 to 4 screenshots or GIFs
- [x] `.env.example` without real keys
- [x] CoinGecko credited wherever its data is shown. Final check on 14 December: the release APK downloaded from GitHub matches the tested build and its signing key, passes the secrets check, and on a fresh install the judge path works and every CoinGecko or GeckoTerminal screen shows its credit. README links and the live API all answer. Only gap: the trade result screen shows the quoted price without "Live quotes from Jupiter".

## Decisions

| Decision | Why |
|---|---|
| Lead with price per share | It is a real problem the data solves, and stands out more than another catalogue. |
| Executable quotes are the price of record | Ondo looks illiquid in pools, yet market makers quote it well. Pool data alone misleads. |
| CoinGecko's tokenized market price is the reference | It covers every issuer. The app labels it as an average of tokenized markets, not the stock exchange price. |
| Practice mode is the default | Nobody spends money by accident, and a judge without funds can still connect and sign. |
| Region check on the server, strict when unsure | Jupiter and the issuers exclude different countries. Issuers whose terms we haven't reviewed are practice-only. |
| Sign only, then execute through Jupiter | Market-maker routes need a signature added after the user's. |
| Asset registry is a generated file in the Worker | Avoids running a database. Rebuild it to pick up new tokens. |
| Android first, then web | Only the native app is judged in this track. |
| Seeker Connect on a Seeker, Mobile Wallet Adapter elsewhere | One `useWallet` hook. Seeker owners skip the wallet chooser; everyone else keeps it. |
| Purchases sized in dollars, sales in dollars or exact shares | A swap fixes what goes in, not what comes out, so only a sale can name exact shares. |
| Price alerts live on the phone | No server keeps a list of people's alerts. They use the CoinGecko price, so they cost no Jupiter calls. |
| No limit orders | Jupiter's need a custodial vault and don't confirm support for these tokens. Alerts that open a trade cover the need. |
| Parity's trade fee through Jupiter's referral program, built but off | The user wanted 0.02%, but Jupiter's order API only accepts 50 to 255 basis points. `/build` allows other fees but loses market makers and gasless orders. |

## Progress

| Step | State |
|---|---|
| 1. Portfolio and "not enough funds" with a real RPC key | Done |
| 2. API on Cloudflare, keys set, app-link file | Done |
| 3. Signed release APK, tested without a dev server | Done |
| 4. Phone and Seeker: connect, practice, one real swap | Done on the Seeker. The other Android phone is not tested. |
| 5. Seeker Connect, then price alerts | Done. Also added: amount slider, exact amounts, fees shown. |
| 6. Icon, README, screenshots, privacy and terms, GitHub release, video plan | Done except filming the video |
| 7. Web app, read-only first | Next: the APK is ready to submit |

## Status

**Working on an emulator, with live data**
- Browse, search, filters and price charts
- Issuer comparison for buying and selling
- Connect and sign through Mobile Wallet Adapter, tested with the official Fake Wallet
- Practice buys: quote, signature, server check, saved position
- Real orders up to the unsigned transaction, and declining in the wallet
- Portfolio, with the same stock added up across issuers
- "Not enough funds", checked in the app and again by the API before anyone is asked to sign
- Amount slider, exact amounts in dollars or shares, and selling everything without leaving a speck
- Jupiter's fee on the trade screen, and the fee and network fee charged on the result screen

**Live on Cloudflare**
- The API at https://parityapp.pydigital.xyz, with all four keys set and every read route passing the smoke test
- Only that domain answers: the workers.dev address and preview links are off (12 December). The icon, privacy and terms pages, and the clearer "not enough funds" errors are live.
- The app-link file. The Fake Wallet shows "Verification successful" for the release build.

**Signed release APK, tested on an emulator without a dev server**
- 12 December, later: rebuilt with the polished always-dark interface (cards, pills, change chips, alert bell in the asset header, trade button pinned to the bottom). Discover, compare, trade and practice buy checked on the emulator; README screenshots retaken from it; installed on the Seeker. `dist/parity-v1.0.0.apk` is this build.
- 84 MB, arm64-v8a and x86_64, calls the live API, passes the secrets check. Rebuilt on 12 December with the new icons and the privacy and terms links: `dist/parity-v1.0.0.apk`.
- 12 December: launcher icon, Fake Wallet connect showing Parity's icon and "Verification successful", practice buy, the Privacy link, and a price alert notification with the new icon that opens a pre-filled trade. Installed on the Seeker too, where Alerts allows 10 for a Genesis Token holder.
- Compare, connect, practice buy, portfolio, declining in the wallet, and going offline and back all work

**Proven on a real Seeker**
- Connect, practice buy, and a real $10 NVIDIA buy signed in the Seeker's own wallet, which then shows in Portfolio
- Seeker Connect: "Connect with Seeker" goes straight to the Seeker's wallet, and "Use another wallet" offers Phantom and Jupiter
- The `.skr` name and the "Seeker verified" Genesis Token badge

**Built but not proven**
- Price alerts, on the emulator with the release build: setting one, the check on opening and "Check now", the check Android runs with the app closed (it ran after 14 minutes), and tapping the notification to open a pre-filled trade at the best issuer, from an open or closed app. Not yet tried on the Seeker.
- Amount slider and exact amounts in dollars or shares. Tested in practice mode; the live API supports it. Not yet used for a real trade.
- A real sell, and the amount slider with real money
- The other Android phone (not a Seeker)
- Paying with SKR or SOL, and practice sells

**Icons, made but not yet in a build**
- A P whose bowl and an amber bar make an equals sign. `scripts/make-icons.py` draws every size: adaptive and themed launcher icons, splash, a one-colour notification icon for price alerts, and the icon wallets show during connect.
- The app sends `identity.icon` as `icon.png`, relative to the identity address. The API serves it from `services/api/public`; the live API needs a deploy before wallets can show it.

**Privacy and terms, written but not yet live**
- Plain-words pages in `services/api/public` (`/privacy`, `/terms`), linked at the bottom of Portfolio. They need the same API deploy as the icon. Questions go to GitHub issues, which assumes the repo will be `Peacanduck/parity`.

**README**
- Judge path, setup, "How Coingecko API is used", "How Solana Mobile is used", and four screenshots from the release build on the emulator (`docs/screenshots`). Its APK link points at the latest GitHub release, which doesn't exist yet.
- Paying with SKR builds an unsigned order on mainnet (checked with an SKR holder's address on 12 December). Not yet signed.

**Parity's trade fee, built but switched off**
- The API sends `referralAccount` and `referralFee` on every Jupiter quote and order when `JUPITER_REFERRAL_ACCOUNT` and `PARITY_FEE_BPS` (50 to 255) are set, and reports `parityFeeBps`. The trade screen then shows a "Parity fee" line, and the result screen mentions it. Jupiter keeps 20% of it.
- Deployed on 12 December with the fee off: the live API reports `parityFeeBps: 0`, and the terms say a fee may be added.
- To switch it on: create the referral account at referral.jup.ag (the user signs), create its token accounts for USDC, SOL and the stock tokens (a missing one means that trade carries no fee), set both values with `wrangler secret put`, and deploy. Then check one live quote: Jupiter's docs don't say whether its `feeBps` already includes the referral fee. If it does, the trade screen counts it twice.

**Security review, 14 December**
- A red-team review of commit `e1bc54a` (private, in `dist/security-review.md`) found no way to move a user's funds, forge a token or read a key. It found that one anonymous script could use up the shared CoinGecko, Jupiter and RPC keys, that an order token could relay any payload forever, and that a `parity://trade` link could show a fake price alert.
- The API fixes are live since 15 December, on branch `security-fixes` (not yet merged into `main`). They add per-visitor limits, per-location budgets for Jupiter and CoinGecko, and order tokens that work for one wallet for 5 minutes. They also tighten the input checks and add security headers. See [REFERENCE.md](REFERENCE.md#limits).
- **Broke real buys, found on 15 December on the Seeker.** The first version, live since about midnight, refused any transaction that differed from the one the API built, and a real $10 buy failed with "This order was not created by Parity". Nothing was traded. The Seeker's wallet adds Lighthouse instructions (`L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95`), which protect the transaction, before signing. `/v1/execute` now checks the wallet's signature instead, and logs the programs called when a wallet changed the order. Fixed live the same morning, and proven with a real NVIDIA buy on the Seeker with v1.0.1.
- What that leaves open: a wallet owner can send their own signed transaction, of any kind, under their own order token. It is limited to 10 a minute and 5 minutes a token. Jupiter accepts the wallet's added instructions. Whether it refuses an unrelated transaction is not confirmed.
- Left to the user: in the Cloudflare dashboard, turn on Always Use HTTPS and HSTS and set the minimum TLS version to 1.2. These are zone settings, so check the other pydigital.xyz sites first.
- App fixes, in v1.0.1 (`dist/parity-v1.0.1.apk`, version code 2, same signing key, passes the secrets check). Not yet released on GitHub.
  - Trade links: a price alert's link names only the alert, and the trade screen reads the target and amount from the alert saved on the phone. Other links open with no amount, and the comparison passes its amount in memory. Tested on the emulator with the review's fake-alert link, a made-up alert id, the comparison at $500, and a real alert notification.
  - Practice receipts: the phone builds the text it signs, and refuses a receipt from the server that doesn't match. A practice buy against the live API worked.

**Landing page**
- Live at https://parity.pydigital.xyz, built in the pydigital.xyz site (D:\code\legal-hub, hosted on Vercel). Its copy was checked on 14 December: it claims nothing that isn't built.

**Not started**
- Video
- Public GitHub repo and a GitHub release with the APK. The user created the repo and pushes it themselves. Ready to push: history checked for secrets on 12 December (clean, commits use the GitHub noreply address). Release notes, the video shot list and the APK are in `dist/`, which git ignores. Ask before pushing or making anything public.
- Web app: read-only pages first, then trading

If time runs short, cut in this order: web trading, SKR payment, selling. Never cut the comparison, practice mode, or testing the release APK.

## Known limits

- A token can only be sold where it was issued. Moving from one issuer to another is a sale and a purchase: Jupiter found no direct route between xStocks and Ondo NVIDIA.
- No limit orders. Jupiter's limit orders hold funds in a custodial vault, start at $10, and its docs don't confirm support for these tokens. Price alerts that open a trade cover the same need.
- Fees: the trade screen shows Jupiter's fee from the quote (0.10% when checked). A gasless order can carry a higher fee, because Jupiter then pays the network fee; the result screen shows the fee actually charged.
- USDC is treated as exactly $1.
- Cloudflare's free plan allows 10 ms of processing per request. A first portfolio load uses about 25 to 60 ms. None has been refused so far, but if "error 1102" appears, move to the paid plan.
- Jupiter's free key is shared by all users. See [REFERENCE.md](REFERENCE.md#limits).
- Practice trades and price alerts are saved only on the phone.
- Alerts compare against the CoinGecko tokenized market price, not a live quote, so they cost no Jupiter calls. Android runs the background check at most every 15 minutes, often later.
- The region lists are a good-faith copy of published terms, not legal advice.
