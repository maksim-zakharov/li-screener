/** Stub decimal.js */
export default class Decimal {
  value: number | string
  constructor(value: number | string = 0) {
    this.value = value
  }
  toNumber(): number {
    return Number(this.value) || 0
  }
  toString(): string {
    return String(this.value)
  }
}
