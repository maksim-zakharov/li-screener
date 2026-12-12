const list = await fetch('http://127.0.0.1:9229/json').then((r) => r.json())
const page = (Array.isArray(list) ? list : [list]).find((t) => t.type === 'page')
if (!page?.webSocketDebuggerUrl) {
  console.error('No CDP page target')
  process.exit(1)
}

const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
const logs = []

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
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    const text = (msg.params.args || [])
      .map((a) => a.value ?? a.description ?? JSON.stringify(a))
      .join(' ')
    logs.push({ kind: 'console', type: msg.params.type, text })
  } else if (msg.method === 'Runtime.exceptionThrown') {
    logs.push({
      kind: 'exception',
      text: msg.params.exceptionDetails?.text,
      desc: msg.params.exceptionDetails?.exception?.description,
    })
  }
})

await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve)
  ws.addEventListener('error', reject)
})

await send('Runtime.enable')
await send('Page.enable')
await send('Page.navigate', { url: 'http://127.0.0.1:5173/#/replay' })
await new Promise((r) => setTimeout(r, 4500))

const evalResult = await send('Runtime.evaluate', {
  expression:
    '({ href: location.href, title: document.title, bodyText: (document.body && document.body.innerText || "").slice(0, 1200), children: document.getElementById("root") ? document.getElementById("root").childElementCount : -1 })',
  returnByValue: true,
})

console.log(JSON.stringify({ evalResult, logs }, null, 2))
ws.close()
