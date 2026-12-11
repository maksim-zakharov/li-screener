/**
 * Browser polyfill for Node-style `ws` (EventEmitter API: on/off/emit/listeners).
 * Wired in vite.config.ts: resolve.alias.ws → this file.
 * Нужен, чтобы alor-api subscriptions работали в браузере.
 *
 * Важно: для `message` DOM получает MessageEvent, а alor-api ждёт raw data —
 * поэтому вешаем обёртку. Обёртка должна жить в Map, иначе `off(handler)`
 * не снимает anonymous wrapper → утечка слушателей → OOM на арбитражах.
 */
class UpWS extends WebSocket {
  constructor(...args) {
    super(...args)

    this.ws = this
    /** @type {Map<string, Map<Function, EventListenerOrEventListenerObject>>} */
    this._handlerWrappers = new Map()
  }

  setMaxListeners = (_val) => {}

  /**
   * @param {string} type
   * @param {Function} handler
   * @returns {EventListenerOrEventListenerObject}
   */
  _getOrCreateWrapper(type, handler) {
    let byType = this._handlerWrappers.get(type)
    if (!byType) {
      byType = new Map()
      this._handlerWrappers.set(type, byType)
    }
    let wrapped = byType.get(handler)
    if (!wrapped) {
      wrapped =
        type === 'message'
          ? (event) => {
              handler(event.data)
            }
          : handler
      byType.set(handler, wrapped)
    }
    return wrapped
  }

  /**
   * @param {string} type
   * @param {Function} handler
   * @returns {EventListenerOrEventListenerObject | undefined}
   */
  _takeWrapper(type, handler) {
    const byType = this._handlerWrappers.get(type)
    if (!byType) {
      return undefined
    }
    const wrapped = byType.get(handler)
    byType.delete(handler)
    if (byType.size === 0) {
      this._handlerWrappers.delete(type)
    }
    return wrapped
  }

  on = (type, handler) => {
    const listener = this._getOrCreateWrapper(type, handler)
    switch (type) {
      case 'error':
      case 'open':
      case 'message':
      case 'close':
        return this.addEventListener(type, listener)
    }
  }

  off = (type, handler) => {
    const listener = this._takeWrapper(type, handler) ?? handler
    switch (type) {
      case 'error':
      case 'open':
      case 'message':
      case 'close':
        return this.removeEventListener(type, listener)
    }
  }

  emit = (type, _handler) => {
    switch (type) {
      case 'open':
        this.ws = new UpWS(this.url)
    }
  }

  /**
   * Как EventEmitter.listeners — оригинальные handler'ы (для alor-api hasListener).
   * @param {string} type
   * @returns {Function[]}
   */
  listeners = (type) => {
    const byType = this._handlerWrappers.get(type)
    if (!byType) {
      return []
    }
    return [...byType.keys()]
  }
}

export { UpWS as WebSocket }
