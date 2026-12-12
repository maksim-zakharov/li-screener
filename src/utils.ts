// @ts-nocheck
import { getSecurity as getMoexSecurity } from '@/ClusterChart/cluster-chart-moex-meta'
const _h: any = new Proxy(function(){}, { get: () => _h, apply: () => _h, construct: () => ({}) })
export async function getSecurity(symbol: string): Promise<Record<string, unknown> | null> {
  return getMoexSecurity(symbol)
}
export const buildForexAlorGatewayBase = _h
export const isElectronShell = _h
export default _h