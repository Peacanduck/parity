import { SeekerConnectButton } from '@solana-mobile/seeker-connect-react-native'
import { Button } from 'heroui-native/button'
import { useToast } from 'heroui-native/toast'
import { View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import type { Wallet } from '@/features/wallet/data-access/use-wallet'
import { formatError } from '@/features/wallet/util/format-error'
import { isNoWallet, isWalletCancel } from '@/features/wallet/util/wallet-errors'

const TOAST_ID = 'wallet-connect-error'

export function WalletUiConnect({ wallet }: { wallet: Wallet }) {
  const { isLight } = useTheme()
  const { toast } = useToast()

  async function connectOther() {
    try {
      toast.hide(TOAST_ID)
      await wallet.connectOther()
    } catch (error) {
      const canceled = isWalletCancel(error)
      toast.show({
        description: canceled
          ? 'You closed the wallet before connecting. Nothing happened.'
          : isNoWallet(error)
            ? 'No Solana wallet was found on this phone. Install one, then come back here.'
            : formatError(error),
        id: TOAST_ID,
        label: canceled ? 'Not connected' : 'Could not connect',
        placement: 'bottom',
        variant: canceled ? 'warning' : 'danger',
      })
    }
  }

  if (!wallet.isSeeker) {
    return (
      <Button onPress={() => void connectOther()} size="lg">
        Connect wallet
      </Button>
    )
  }
  return (
    <View className="gap-3">
      {/* Seeker Connect shows its own progress and error messages. */}
      <SeekerConnectButton
        onPress={() => void wallet.connect().catch(() => undefined)}
        style={{ height: 56 }}
        theme={isLight ? 'light' : 'dark'}
      />
      <Button onPress={() => void connectOther()} size="lg" variant="secondary">
        Use another wallet
      </Button>
    </View>
  )
}
