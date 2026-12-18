import { describe, expect, it } from 'vitest'
import { normalizeReportedWindowPath } from './tauri-window-layout'

describe('normalizeReportedWindowPath', () => {
  it('склеивает pathname и search HashRouter', () => {
    expect(normalizeReportedWindowPath('/scalp-twap', '?symbol=SI-3.27')).toBe(
      '/scalp-twap?symbol=SI-3.27',
    )
  })

  it('для пустого пути возвращает корень', () => {
    expect(normalizeReportedWindowPath('', '')).toBe('/')
  })
})
