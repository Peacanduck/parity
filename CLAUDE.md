# CLAUDE.md

Instructions for coding agents working in this repo.

- Why the product exists, what was decided and what is left: [CONTEXT.md](CONTEXT.md)
- API routes, addresses, limits and outside docs: [REFERENCE.md](REFERENCE.md)

## Layout

| Path | What it is |
|---|---|
| `packages/core` | Shared types, price maths, ranking, region rules, practice receipt. No dependencies. |
| `services/api` | Cloudflare Worker (Hono). The only place that holds keys. |
| `apps/mobile` | Android app: Expo, React Native, Solana Kit, Expo Router, HeroUI Native, Uniwind. |
| `scripts` | Asset registry builder, live API check, APK secrets check. |

These are separate npm packages, not workspaces. The app and the API link to `packages/core` by path.

## Commands

Needs Node 22.13 or later. Run from the repo root unless noted.

```sh
npm run setup        # install everything (uses npm 11: npm 10.9 crashes while resolving vitest)
npm test             # core and API tests
npm run typecheck    # all three packages
npm run api          # API on http://localhost:8787
npm run registry     # rebuild services/api/src/registry.json (reads .env, about 1,100 CoinGecko calls)
node scripts/smoke-api.mjs                     # call every read route of a running API
node scripts/check-apk-secrets.mjs <file.apk>  # fail if a key is in the APK or git
```

In `apps/mobile`: `npm run lint:check`, `npm run format:check`.

### Running the app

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

Use JDK 17. Expo Go does not work, because the wallet library needs a native build.

### Release APK

```sh
cd apps/mobile/android
NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64 -PparityKeystore=<path to keystore.properties>
node ../../../scripts/check-apk-secrets.mjs app/build/outputs/apk/release/app-release.apk
```

The keystore lives outside the repo. Without `-PparityKeystore` the build uses the debug key, and wallets can't verify the app. Pass it to `assembleDebug` too, and debug and release builds can replace each other without uninstalling.

## Rules

**Keys**
- No key may reach `apps/mobile`, the future web app, or git. A leaked key disqualifies the entry.
- Keys live in `.env` and `services/api/.dev.vars`, both ignored, or in `wrangler secret`. Example files hold names only.
- Anything named `EXPO_PUBLIC_*` ships inside the APK. Only the API address belongs there.

**Prices**
- Never compare issuers by listed token price. Sources disagree on whether they already adjust for splits. Use an executable quote and the mint's on-chain multiplier, through `packages/core/src/price.ts`.
- Any new ranking or unit rule goes in `packages/core` with a test.
- Never rank a token whose units are not verified (pre-IPO) or whose price is more than 5% from the reference.

**Trading**
- Agents never approve, sign or send a real trade. Test up to the unsigned order, and decline in the wallet.
- Jupiter can build an order for an empty wallet, so `/v1/order` checks the balance and the SOL for fees itself. Keep that check.
- A purchase is always sized in dollars, because a swap fixes what goes in, not what comes out. Only a sale can name exact shares.
- Never require the signed transaction to equal the one the API built: the Seeker's wallet adds Lighthouse instructions before signing, and real buys failed. Check the wallet's signature instead.
- Wallets sign only; `/v1/execute` sends. Sign-and-send breaks market-maker routes, which need a second signature.
- The region check runs on the server and uses Cloudflare's `request.cf`, never a header. If a source is unclear, block.
- Practice mode must always work without funds, and must always be labelled as practice.

**Data credit**
- Every screen showing CoinGecko or GeckoTerminal data renders `DataSource` next to it. Jupiter quotes are credited to Jupiter.

**Interface copy**
- Plain words and sentence case. State facts ("lowest price per share"), never advice ("you should buy").
- Errors say what happened and what to do next.

## Gotchas

- **`apps/mobile/android` is generated and ignored.** Change native settings in `app.json` or `apps/mobile/plugins`, then run prebuild again. If it fails with `EBUSY`, Metro or Android Studio has the folder open: add `--no-clean`.
- **Windows path limit.** `plugins/with-short-native-paths.js` moves native build caches to `.cxx/` at the repo root. Do not lower `CMAKE_OBJECT_PATH_MAX`: that turns off the shortening it depends on.
- **Workers and shared promises.** `services/api/src/cache.ts` stores finished values only. A request that awaits another request's network call can hang.
- **adb hangs when Metro is off.** A dev build on the emulator keeps retrying port 8081 through `adb reverse`, which blocks every adb command. Start Metro instead of killing adb, and close the app before stopping Metro.
- **Solana RPC.** `api.mainnet-beta.solana.com` answers 403 to Workers. PublicNode accepts them but refuses wallet-balance lookups, so the portfolio needs a provider key.
- **Live API.** Deploy from `services/api` with `npm run deploy`, and ask first. `QUOTE_SIGNING_SECRET` differs between live and local, so an order or practice quote from one is refused by the other.
- **Stale `wrangler dev`.** On Windows, stopping it can leave child processes on port 8787, and old code keeps answering. Check the port if changes seem ignored.
- **Fonts.** Each weight is its own family. Use `Txt` from `@/ui`, because `font-sans` next to `font-bold` cancels the bold.
- **Metro and `CI=1`.** It turns off file watching, so the app keeps running old code.
- **Links reuse screens.** Opening a link to a route that is already showing keeps its old state. `trade/[id].tsx` sets a `key` from its parameters for this reason.
- **Release builds shrink code with R8.** A library that creates classes by reflection can work in dev and crash in release. WorkManager did: `app.json` keeps Room database constructors through `expo-build-properties`. Always run the release APK after adding a native library.
- **Background tasks start at `index.js`.** Expo Router only loads layouts when it draws a screen, which never happens in the background, so `TaskManager.defineTask` is imported from `index.js`. Defined anywhere else, the job runs but hangs.
- **Testing background alerts.** Use a release build: a dev build needs Metro to run JavaScript in the background. Forcing the job with `cmd jobscheduler run` does not work, because WorkManager reschedules it when the process starts. Go home, `am kill` the app (force-stop also clears its notifications), and wait about 15 minutes.
- **Wallets.** Use `useWallet` in `features/wallet/data-access`, never `useMobileWallet` directly. It picks Seeker Connect on a Seeker and Mobile Wallet Adapter elsewhere.
- **Wallet logs.** The wallet library writes connection tokens to logcat, even in release builds. Delete any log you save.
- **Wallet identity.** The app's identity address must be `https`. Seeker's wallet can end the session for a custom scheme.
- **Returning from the wallet.** The first request afterwards sometimes failed, so `src/lib/api.ts` retries. Keep every route safe to repeat.
