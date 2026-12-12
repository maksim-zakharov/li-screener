const list = await fetch('http://127.0.0.1:9230/json').then((r) => r.json())
const page = (Array.isArray(list) ? list : [list]).find((t) => t.type === 'page')
if (!page?.webSocketDebuggerUrl) {
  console.error('No CDP page')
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
    logs.push({
      kind: 'console',
      type: msg.params.type,
      text: (msg.params.args || [])
        .map((a) => a.value ?? a.description ?? '')
        .join(' '),
    })
  } else if (msg.method === 'Runtime.exceptionThrown') {
    logs.push({
      kind: 'exception',
      text:
        msg.params.exceptionDetails?.exception?.description ??
        msg.params.exceptionDetails?.text,
    })
  }
})

await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve)
  ws.addEventListener('error', reject)
})

await send('Runtime.enable')
await send('Page.enable')
await send('Page.navigate', { url: 'http://tauri.localhost/#/replay' })
await new Promise((r) => setTimeout(r, 6000))

const evalResult = await send('Runtime.evaluate', {
  expression: `(() => {
    const origin = location.origin;
    const href = location.href;
    const body = (document.body && document.body.innerText || '').slice(0, 800);
    const errEl = document.body && document.body.innerText.includes('Failed to fetch');
    return (async () => {
      let invokeBase = null;
      let invokeErr = null;
      try {
        if (window.__TAURI_INTERNALS__?.invoke) {
          invokeBase = await window.__TAURI_INTERNALS__.invoke('get_replay_api_base');
        }
      } catch (e) {
        invokeErr = String(e);
      }
      let fetchResult = null;
      if (invokeBase) {
        try {
          const r = await fetch(invokeBase.replace(/\\/$/, '') + '/replay/symbols?counts=0');
          const text = await r.text();
          fetchResult = { ok: r.ok, status: r.status, len: text.length, sample: text.slice(0, 120) };
        } catch (e) {
          fetchResult = { error: String(e) };
        }
      }
      return { origin, href, errEl, invokeBase, invokeErr, fetchResult, body };
    })();
  })()`,
  awaitPromise: true,
  returnByValue: true,
})

console.log(JSON.stringify({ evalResult, logs: logs.slice(-30) }, null, 2))
ws.close()
