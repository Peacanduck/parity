import { SeekerConnect, type StoredAuthorization } from '@solana-mobile/seeker-connect-react-native'
import { address, getTransactionDecoder, getTransactionEncoder, type Address } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'

import { IDENTITY_URI } from '@/lib/config'

const AUTHORIZATION = ['seeker-authorization']
const AVAILABILITY = ['seeker-availability']

let configured: Promise<void> | undefined
const seeker = async () => {
  configured ??= SeekerConnect.configure({ identity: { name: 'Parity', uri: IDENTITY_URI } })
  await configured
  return SeekerConnect
}

export interface WalletAccount {
  address: Address
  label?: string
}

/**
 * One wallet for the whole app. On a Seeker it goes straight to the phone's own wallet through Seeker Connect.
 * Everywhere else, or if the person prefers another wallet, it uses Mobile Wallet Adapter.
 */
export function useWallet() {
  const queryClient = useQueryClient()
  const mobile = useMobileWallet()
  const { data: availability } = useQuery({
    queryFn: async () => (await seeker()).walletAvailability(),
    queryKey: AVAILABILITY,
    staleTime: Infinity,
  })
  // Restoring reads the saved authorization. It never opens the wallet.
  const { data: authorization } = useQuery({
    queryFn: async () => (await seeker()).restore(),
    queryKey: AUTHORIZATION,
    staleTime: Infinity,
  })
  const setAuthorization = (value: StoredAuthorization | null) => queryClient.setQueryData(AUTHORIZATION, value)

  const isSeeker = availability === 'certified'
  const seekerAccount = authorization?.accounts[0]
  const account: WalletAccount | undefined = seekerAccount
    ? { address: address(seekerAccount.address), label: seekerAccount.label }
    : mobile.account

  async function connectSeeker() {
    setAuthorization(await (await seeker()).connect())
  }

  return {
    account,
    /** Connects the Seeker's own wallet on a Seeker, or shows the wallet chooser elsewhere. */
    connect: async () => {
      if (isSeeker) await connectSeeker()
      else await mobile.connect()
    },
    connectOther: async () => void (await mobile.connect()),
    disconnect: async () => {
      if (!seekerAccount) return mobile.disconnect()
      await (await seeker()).disconnect()
      setAuthorization(null)
    },
    isSeeker,
    signMessage: async (message: Uint8Array): Promise<Uint8Array> => {
      if (!seekerAccount) return mobile.signMessages(message)
      const [signed] = await (await seeker()).signMessages([seekerAccount.address], [message])
      return signed!
    },
    /** Takes and returns wire bytes. The wallet signs only: Jupiter sends the transaction. */
    signTransaction: async (transaction: Uint8Array): Promise<Uint8Array> => {
      if (seekerAccount) {
        const [signed] = await (await seeker()).signTransactions([transaction])
        return signed!
      }
      const signed = await mobile.signTransactions(getTransactionDecoder().decode(transaction))
      return new Uint8Array(getTransactionEncoder().encode(signed))
    },
  }
}

export type Wallet = ReturnType<typeof useWallet>
