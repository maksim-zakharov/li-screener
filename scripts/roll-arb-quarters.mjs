import fs from 'node:fs'

const path = new URL('../src/arbitrages/arb-pairs.ts', import.meta.url)
let c = fs.readFileSync(path, 'utf8')

const ROOTS = [
  'SI',
  'EU',
  'CNY',
  'GOLD',
  'SILV',
  'PLT',
  'PLD',
  'ED',
  'NASD',
  'MIX',
  'UCNY',
  'GL',
  'SBRF',
  'GAZR',
  'NOTKM',
  'PLZLM',
  'SNGR',
  'CHMFM',
  'MTSI',
  'TRNF',
  'LKOH',
  'ROSN',
  'GMKN',
  'VTBR',
  'MGNT',
  'MOEX',
  'TATN',
  'NLMK',
  'MAGN',
  'ALRS',
  'AFLT',
  'AFKS',
  'RTKM',
  'HYDR',
  'FEES',
  'IRAO',
  'SIBN',
  'MTLR',
  'RUAL',
  'YDEX',
  'POSI',
  'VKCO',
  'TCSG',
  'OZON',
  'BELU',
  'SFIN',
  'PHOR',
  'SMLT',
  'FLOT',
  'BSPB',
  'CBOM',
  'MDMG',
  'RENI',
  'LENT',
  'FIXR',
  'UPRO',
]

const protect = ['NG-12.26', 'BTC-12.26', 'ETH-12.26', 'SOL-12.26', 'XRP-12.26', 'TRX-12.26']
protect.forEach((p, i) => {
  c = c.split(p).join(`@@P${i}@@`)
})

// After protect: all remaining -3.27 / -12.26 are quarterly (incl. stockFuturePair template).
c = c.replaceAll('-3.27', '-6.27')
c = c.replaceAll('-12.26', '-3.27')

// bare expiry args: '3.27' → '6.27', then '12.26' → '3.27'
c = c.replaceAll("'3.27'", "'6.27'")
c = c.replaceAll("'12.26'", "'3.27'")
c = c.replaceAll('"3.27"', '"6.27"')
c = c.replaceAll('"12.26"', '"3.27"')

protect.forEach((p, i) => {
  c = c.split(`@@P${i}@@`).join(p)
})

fs.writeFileSync(path, c)

const checks = [
  'GOLD-3.27/GOLD-6.27',
  'SI-3.27/USDRUBF',
  'SI-6.27/USDRUBF',
  'NG-12.26',
  'BTCUSDF/BTC-12.26',
  "cexGoldSilverBasisPair('3.27'",
  "cexGoldSilverBasisPair('6.27'",
  'ED-3.27/ED-6.27',
  '-12.26',
]
for (const s of checks) {
  console.log(c.includes(s) ? 'OK' : 'MISS', s)
}
console.log(
  'remaining rooted 12.26:',
  [...c.matchAll(/[A-Z][A-Z0-9]*-12\.26/g)].map((m) => m[0]).filter((v, i, a) => a.indexOf(v) === i),
)
