import fs from 'node:fs'

const files = [
  'src/arbitrages/arb-pairs-categories.test.ts',
  'src/arbitrages/metal-triple-kind.test.ts',
  'src/arbitrages/ticker-to-custom-arb-pair.test.ts',
  'src/arbitrages/arb-leg-catalog.test.ts',
  'src/arbitrages/arb-list-custom-storage.test.ts',
  'src/arbitrages/arb-custom-spread-input.test.ts',
  'src/chart/chart-fair-si-usdrubf.test.ts',
]

const protect = ['NG-12.26', 'BTC-12.26', 'ETH-12.26', 'SOL-12.26', 'XRP-12.26', 'TRX-12.26']
const root = new URL('..', import.meta.url)

for (const rel of files) {
  const path = new URL(rel, root)
  if (!fs.existsSync(path)) {
    console.log('skip', rel)
    continue
  }
  let c = fs.readFileSync(path, 'utf8')
  const before = c
  protect.forEach((p, i) => {
    c = c.split(p).join(`@@P${i}@@`)
  })
  c = c.replaceAll('-3.27', '-6.27')
  c = c.replaceAll('-12.26', '-3.27')
  c = c.replaceAll("'3.27'", "'6.27'")
  c = c.replaceAll("'12.26'", "'3.27'")
  protect.forEach((p, i) => {
    c = c.split(`@@P${i}@@`).join(p)
  })
  if (c !== before) {
    fs.writeFileSync(path, c)
    console.log('updated', rel)
  } else {
    console.log('unchanged', rel)
  }
}
