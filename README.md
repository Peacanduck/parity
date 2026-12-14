# Parity

**Compare tokenized stocks by their real price per share, then buy the cheapest with one wallet approval.**

The same stock is sold on Solana by several issuers, such as xStocks, Ondo and Backpack. Their listed prices can't be compared, because one token isn't always one share: splits and reinvested dividends change how many shares a token holds. After SanDisk's 8-for-1 split, one issuer's token listed at $694, another's at $1,299 and a third at $87, yet all three cost about $86.70 per share.

Parity gets a live quote from every issuer, divides by the shares each token really holds on-chain, and ranks them. Of the 786 tokenized stocks, ETFs and metals we found on Solana, 251 have two or more issuers.

Built for CoinGecko's Long Tail hackathon, Seeker Mobile Apps track.

**Demo video:** https://youtu.be/CMr-plHvVq8 · **Website:** https://parity.pydigital.xyz · **Android APK:** [latest release](https://github.com/Peacanduck/parity/releases/latest)

| Discover | Compare issuers | Trade | Wallet connect |
|---|---|---|---|
| ![Discover: tokenized stocks, ETFs and metals with their issuer count](docs/screenshots/discover.png) | ![SanDisk priced per share at three issuers, lowest marked](docs/screenshots/compare.png) | ![Practice buy of $100 of SanDisk from Backpack](docs/screenshots/trade.png) | ![Wallet showing Parity's icon and "Verification successful"](docs/screenshots/wallet-connect.png) |

Screenshots are from the signed release APK on an Android emulator.

## Try it in five minutes (judges start here)

You need an Android phone or emulator. No funds and no account.

1. **Install Parity**: download [`parity-v1.0.0.apk`](https://github.com/Peacanduck/parity/releases/latest) from the latest release and open it. Allow installs from your browser if Android asks.
2. **Install a wallet**: any Solana Mobile Wallet Adapter wallet works, such as the Seeker's own wallet, Phantom or Solflare. To test without funds, install `fakewallet-v1-release.apk`, Solana Mobile's test wallet, from the [Mobile Wallet Adapter releases](https://github.com/solana-mobile/mobile-wallet-adapter/releases).
3. **Compare**: open Parity, tap a stock such as Nvidia or SanDisk, and look at **Price per share**. Each issuer's token is priced per real share, and the lowest is marked.
4. **Practice buy**: tap the issuer marked "Lowest price". The trade screen starts in **Practice**. Tap **Connect wallet** and approve in the wallet, then tap **Practice buy $100.00** and approve the message. Your wallet signs a receipt; no money moves.
5. **See it**: tap **See portfolio**. The practice position appears under **Practice trades**.

Also worth a look: the bell at the top of any asset page, which sets a price alert, the **Selling** tab of the comparison, and **Real money** on the trade screen. Real trades are blocked in places where Jupiter or the token's issuer doesn't allow them, including the United States; practice mode works everywhere.

## How Coingecko API is used

Every CoinGecko call goes through the Parity API, which holds the Pro key and caches answers. The app never sees the key. Every screen that shows CoinGecko or GeckoTerminal data credits it with the [`DataSource`](apps/mobile/src/ui/index.tsx) line.

| Endpoint | Where you see it | Why | Code |
|---|---|---|---|
| `/rwas/markets` | Discover list, Portfolio values | One call gives every tokenized stock, ETF and metal with its price and 24h change, so the list and the portfolio stay cheap to load. | [`listAssets`](services/api/src/coingecko.ts#L37), [`portfolio.ts`](services/api/src/portfolio.ts) |
| `/rwas/{id}` | Asset page header; the reference in the comparison | `tokenized_market_data.current_price` covers every issuer, so it is the reference each live quote is checked against. A quote more than 5% away is shown as unverified and never ranked. | [`assetMarket`](services/api/src/coingecko.ts#L69), [`compare.ts`](services/api/src/compare.ts#L27), [`price.ts`](packages/core/src/price.ts#L12) |
| `/rwas/{id}?tokens=true` | Which issuers appear at all | Lists each asset's tokens and their Solana mints. The registry builder turns this into the list of 786 assets and their issuers. | [`build-registry.mjs`](scripts/build-registry.mjs#L32) |
| `/rwas/{id}/market_chart` | **Price history** chart on the asset page | 1 day, 7 days, 30 days and 1 year, reduced to 150 points. | [`assetChart`](services/api/src/coingecko.ts#L81), [`price-chart.tsx`](apps/mobile/src/features/market/price-chart.tsx) |
| `/onchain/simple/networks/solana/token_price/{mints}` | "$251K in pools, $183K traded today" under each issuer; SKR in Portfolio | GeckoTerminal pool liquidity and volume for each issuer's token, and prices for SKR and pre-IPO tokens, which have no `/rwas` price. | [`onchainStats`](services/api/src/coingecko.ts#L99) |
| `/simple/price` | Portfolio SOL balance; paying with SOL | The SOL price in dollars. | [`solPrice`](services/api/src/coingecko.ts#L121) |

Price alerts also use the CoinGecko price: the phone compares it with your target, so alerts cost no trading quotes. See [`check-alerts.ts`](apps/mobile/src/features/alerts/check-alerts.ts).

Live quotes, the price of record for ranking, come from Jupiter and are credited to Jupiter. The formula is in [`packages/core/src/price.ts`](packages/core/src/price.ts): price per share = dollars paid ÷ (tokens received × shares per token), where shares per token comes from the mint's on-chain multiplier.

## How Solana Mobile is used

Everything here works in the release APK and was checked on a Seeker unless it says otherwise.

- **Mobile Wallet Adapter.** Connect, sign a message (the practice receipt) and sign a transaction (a real trade). Wallets only sign: the Parity API sends the signed transaction through Jupiter, because market-maker routes add a second signature after yours. Tested with the Fake Wallet on an emulator and with the Seeker's wallet, including a real $10 NVIDIA buy. See [`use-wallet.ts`](apps/mobile/src/features/wallet/data-access/use-wallet.ts).
- **Verified app identity.** The API serves [`/.well-known/assetlinks.json`](https://parityapp.pydigital.xyz/.well-known/assetlinks.json) with the release key's fingerprint, so wallets show "Verification successful" and Parity's icon when you connect.
- **Seeker Connect.** On a Seeker, **Connect with Seeker** goes straight to the phone's own wallet with no wallet chooser. **Use another wallet** falls back to Mobile Wallet Adapter, which offers Phantom, Jupiter and others. One hook, [`useWallet`](apps/mobile/src/features/wallet/data-access/use-wallet.ts), picks the right one.
- **Seeker Genesis Token.** A wallet holding one shows a "Seeker verified" badge in Portfolio, and gets 10 price alerts instead of 3. See [`wallet-feature-account.tsx`](apps/mobile/src/features/wallet/wallet-feature-account.tsx) and [`use-alert-slots.ts`](apps/mobile/src/features/alerts/use-alert-slots.ts).
- **.skr names.** Portfolio shows the wallet's primary `.skr` name next to its address.
- **SKR.** Portfolio shows your SKR balance in dollars, and a buy can be paid with SKR. Paying with SKR was checked on mainnet up to the unsigned order, not yet with a signed trade.
- **Release-signed APK** with an `https` app identity, ready for the dApp Store.

## Business model

The comparison and practice mode stay free. Any fee is shown before anyone signs.

| Way to earn | State |
|---|---|
| Free comparison, practice and real trades | Live |
| 10 price alerts instead of 3 for Seeker Genesis Token holders | Live |
| Parity's own fee on real trades, through Jupiter's referral program (0.5% to 2.55%) | Built, switched off |
| Parity Pro: more alerts, alerts when one issuer gets cheaper per share than another, and portfolio export, paid monthly in SKR or USDC | Planned, not built |

Details and open questions are in [docs/monetization.md](docs/monetization.md).

## Run it yourself

Needs Node 22.13 or later. Run from the repo root.

| Path | What it is |
|---|---|
| `packages/core` | Shared types, price maths, ranking, region rules. No dependencies. |
| `services/api` | Cloudflare Worker (Hono). The only place that holds keys. |
| `apps/mobile` | Android app: Expo, React Native, Solana Kit, Expo Router, HeroUI Native. |
| `scripts` | Asset registry builder, live API check, APK secrets check, icon drawing. |

### API

```sh
npm run setup                                              # installs all three packages
cp services/api/.dev.vars.example services/api/.dev.vars   # then fill in the keys below
npm test
npm run api                                                # http://localhost:8787
node scripts/smoke-api.mjs                                 # calls every read route
```

| Setting | Needed | Notes |
|---|---|---|
| `COIN_GECKO_API` | Yes | CoinGecko Pro key |
| `SOLANA_RPC_URL` | Yes | Must accept Cloudflare Workers and wallet-balance lookups, for example Helius |
| `QUOTE_SIGNING_SECRET` | Yes | At least 32 random characters |
| `JUPITER_API_KEY` | For real use | Without it, about one quote every two seconds |
| `JUPITER_REFERRAL_ACCOUNT`, `PARITY_FEE_BPS` | No | Parity's own trade fee through Jupiter's referral program, 50 to 255 basis points. Off unless both are set. |

To deploy, set each value with `npx wrangler secret put <NAME>` in `services/api`, then `npm run deploy`. To pick up newly listed tokens, put `COIN_GECKO_API` in a root `.env` and run `npm run registry` (about 1,100 CoinGecko calls).

### App

Use JDK 17. Expo Go doesn't work, because the wallet library needs a native build.

```sh
cd apps/mobile
npx expo prebuild -p android
cd android
./gradlew assembleDebug -PreactNativeArchitectures=x86_64   # arm64-v8a for a phone
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:8787 tcp:8787
adb reverse tcp:8081 tcp:8081
cd .. && npx expo start --dev-client
```

Debug builds call the API on `localhost:8787`; release builds call the live API. Set `EXPO_PUBLIC_API_URL` to use another one. It ships inside the APK, so it must never hold a key.

A release build needs your own signing key. Wallets verify the app against the fingerprint in `services/api/src/index.ts`, so change that to your key's.

```sh
cd apps/mobile/android
NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64 -PparityKeystore=<path to keystore.properties>
node ../../../scripts/check-apk-secrets.mjs app/build/outputs/apk/release/app-release.apk
```

## Good to know

- Practice mode is the default, so nobody spends money by accident. Practice trades and price alerts are saved on the phone only.
- A purchase is sized in dollars, because a swap fixes what goes in, not what comes out. A sale can name exact shares.
- A token can only be sold back where it was issued. Moving between issuers is a sale and a purchase.
- The reference price is CoinGecko's average across tokenized markets, not the stock exchange price.
- Parity shows facts, not advice. [Privacy](https://parityapp.pydigital.xyz/privacy) · [Terms](https://parityapp.pydigital.xyz/terms)

## History

Parity started on 11 December 2026 from the official `expo-kit-wallet` template (Expo, React Native and Solana Kit), whose Apache 2.0 licence is kept in `apps/mobile/LICENSE`. Everything else was built during the hackathon.
