import { ALERT_SLOTS } from '@parity/core'
import { address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { hasSeekerGenesisToken } from '@solana-mobile/skr-genesis-token'

import { mainnetRpc } from '@/features/wallet/data-access/mainnet-rpc'
import { useWallet } from '@/features/wallet/data-access/use-wallet'

/** Seeker Genesis Token holders get more alerts. Without a connected wallet, the standard number applies. */
export function useAlertSlots() {
  const wallet = useWallet()
  const owner = wallet.account?.address
  const { data: isSeeker } = useQuery({
    enabled: !!owner,
    queryFn: () => hasSeekerGenesisToken(mainnetRpc, address(owner!)),
    queryKey: ['has-seeker-genesis-token', owner],
    staleTime: 60 * 60 * 1000,
  })
  return { isSeeker: !!isSeeker, slots: isSeeker ? ALERT_SLOTS.seeker : ALERT_SLOTS.standard }
}
