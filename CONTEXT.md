# Context

What Parity is, why it works the way it does, and what is left. Last updated 11 December 2026.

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

- [ ] Public GitHub repo
- [ ] Installable APK linked from the README
- [ ] Demo video, 3 minutes at most, showing the wallet flow
- [ ] README with setup steps, "How Coingecko API is used", "How Solana Mobile is used", and 2 to 4 screenshots or GIFs
- [x] `.env.example` without real keys
- [x] CoinGecko credited wherever its data is shown (check again before submitting)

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

## Status

**Working on an emulator, with live data**
- Browse, search, filters and price charts
- Issuer comparison for buying and selling
- Connect and sign through Mobile Wallet Adapter, tested with the official Fake Wallet
- Practice buys: quote, signature, server check, saved position
- Real orders up to the unsigned transaction, and declining in the wallet

**Built but not proven**
- A completed real swap. None has been signed.
- The portfolio screen. Its calculation passed on three public wallets, but the screen needs a provider RPC key. The "not enough funds" check uses the same data.
- Paying with SKR or SOL, and practice sells
- `.skr` names and the Seeker Genesis Token badge, reused from the template and not tested on a Seeker

**Not started**
- API deployment, and the app-link file that lets wallets verify the app
- Seeker Connect
- Price alerts with a pre-filled trade
- Signed release APK, app icon, README, screenshots, video
- Privacy and terms pages
- Web app: read-only pages first, then trading

If time runs short, cut in this order: web trading, alerts, SKR payment, selling. Never cut the comparison, practice mode, or testing the release APK.

## Known limits

- USDC is treated as exactly $1.
- Jupiter's free key is shared by all users. See [REFERENCE.md](REFERENCE.md#limits).
- Practice trades are saved only on the phone.
- The region lists are a good-faith copy of published terms, not legal advice.
