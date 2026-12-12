import { writeFileSync } from 'node:fs'

const list = await fetch('http://127.0.0.1:9229/json').then((r) => r.json())
const page = (Array.isArray(list) ? list : [list]).find((t) => t.type === 'page')
if (!page?.webSocketDebuggerUrl) {
  console.error('No CDP page target')
  process.exit(1)
}

const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 0
const pending = new Map()

function send(method, params = {}) {
  const msgId = ++id
  return new Promise((resolve, reject) => {
    pending.set(msgId, { resolve, reject })
    ws.send(JSON.stringify({ id: msgId, method, params }))
  })
}

ws.addEventListener('message', (event) => {
  const msg = JSON.parse(String(event.data))
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    if (msg.error) reject(msg.error)
    else resolve(msg.result)
  }
})

await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve)
  ws.addEventListener('error', reject)
})

await send('Page.enable')
await send('Page.navigate', { url: 'http://127.0.0.1:5173/#/replay' })
await new Promise((r) => setTimeout(r, 3500))
const shot = await send('Page.captureScreenshot', { format: 'png' })
writeFileSync('scripts/replay-shot.png', Buffer.from(shot.data, 'base64'))
console.log('wrote scripts/replay-shot.png', shot.data.length)
ws.close()
