import Ionicons from '@expo/vector-icons/Ionicons'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useToast } from 'heroui-native/toast'
import { useState } from 'react'
import { Pressable, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import type { WalletAccount } from '@/features/wallet/data-access/use-wallet'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'

const WALLET_DISCONNECT_TOAST_ID = 'wallet-disconnect-error'

export function WalletFeatureAccount({
  account,
  disconnect,
}: {
  account: WalletAccount
  disconnect: () => Promise<void>
}) {
  const label = account.label ?? 'Mobile wallet'
  const { colors } = useTheme()
  const { toast } = useToast()
  const [isDisconnecting, setIsDisconnecting] = useState(false)
  const { data: skrDomain } = useGetPrimarySkrDomain(account.address)
  const { data: isSeekerVerified } = useHasSeekerGenesisToken(account.address)

  async function handleDisconnect() {
    if (isDisconnecting) {
      return
    }

    setIsDisconnecting(true)
    try {
      toast.hide(WALLET_DISCONNECT_TOAST_ID)
      await disconnect()
    } catch (error) {
      toast.show({
        description: formatError(error),
        id: WALLET_DISCONNECT_TOAST_ID,
        label: 'Could not disconnect wallet',
        placement: 'bottom',
        variant: 'danger',
      })
    } finally {
      setIsDisconnecting(false)
    }
  }

  return (
    <Card className="gap-2 rounded-2xl border border-border p-5">
      <View className="flex-row items-center gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-full bg-surface-secondary">
          <Ionicons color={colors.foreground} name="wallet-outline" size={20} />
        </View>
        <Card.Title className="flex-1 text-xl font-bold">{label}</Card.Title>
        <Pressable
          accessibilityLabel="Disconnect wallet"
          accessibilityRole="button"
          className="h-10 w-10 items-center justify-center rounded-full border border-border"
          disabled={isDisconnecting}
          onPress={() => void handleDisconnect()}
        >
          <Ionicons color={colors.foreground} name="power" size={18} />
        </Pressable>
      </View>
      <Card.Description className="leading-relaxed">
        {skrDomain ? `${skrDomain} · ${ellipsify(account.address)}` : ellipsify(account.address)}
      </Card.Description>
      {isSeekerVerified ? (
        <Chip className="self-start" color="success" size="sm" variant="soft">
          Seeker verified
        </Chip>
      ) : null}
    </Card>
  )
}
