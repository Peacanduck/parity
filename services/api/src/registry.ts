import type { AssetType, IssuerToken } from '@parity/core'
import data from './registry.json'

export interface RegistryAsset {
  id: string
  symbol: string
  name: string
  type: AssetType
  tokens: IssuerToken[]
}

const assets = data.assets as RegistryAsset[]
const byId = new Map(assets.map((asset) => [asset.id, asset]))
const byMint = new Map(assets.flatMap((asset) => asset.tokens.map((token) => [token.mint, { asset, token }] as const)))

export const findAsset = (id: string) => byId.get(id)
export const findToken = (mint: string) => byMint.get(mint)
export const allMints = () => [...byMint.keys()]
export const issuerCount = (asset: RegistryAsset) => new Set(asset.tokens.map((token) => token.issuerId)).size
