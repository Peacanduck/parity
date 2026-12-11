import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createSolanaMainnet, MobileWalletProvider, type AppIdentity } from '@wallet-ui/react-native-kit'
import { HeroUINativeProvider } from 'heroui-native/provider'
import type { ReactNode } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { ShellUiThemeStatusBar } from '@/features/shell/ui/shell-ui-theme-status-bar'
import { ApiRequestError } from '@/lib/api'
import { IDENTITY_URI } from '@/lib/config'

const identity: AppIdentity = { name: 'Parity', uri: IDENTITY_URI }
// Stocks and their issuers' tokens only exist on mainnet. Swaps go through the Parity API, not this RPC.
const mainnet = createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' })

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A clear "no" from the API will not change on retry.
      retry: (count, error) => count < 2 && !(error instanceof ApiRequestError && error.status < 500),
      staleTime: 15_000,
    },
  },
})

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <HeroUINativeProvider config={{ devInfo: { stylingPrinciples: false } }}>
        <QueryClientProvider client={queryClient}>
          <MobileWalletProvider cluster={mainnet} identity={identity}>
            {children}
            <ShellUiThemeStatusBar />
          </MobileWalletProvider>
        </QueryClientProvider>
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  )
}
