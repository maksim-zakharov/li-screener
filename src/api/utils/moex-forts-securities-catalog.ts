// @ts-nocheck
const _h: any = new Proxy(function(){}, { get: () => _h, apply: () => _h })
export const ALOR_TRADING_STATUS_CLOSED = 'closed'
export const ALOR_TRADING_STATUS_NORMAL = 'normal'
export function isAlorTradingClosed() { return false }
export function lookupMoexFortsSecurity() { return null }
export function parseAlorTradingStatus() { return ALOR_TRADING_STATUS_NORMAL }
export default _h
