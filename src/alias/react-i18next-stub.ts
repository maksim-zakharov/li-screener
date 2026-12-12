/**
 * Минимальный stub react-i18next.
 * Второй аргумент у реального `t` часто — options `{ ticker }`, не defaultValue:
 * нельзя возвращать объект — React падает с «Objects are not valid as a React child».
 */
function formatKey(key: string, opts?: Record<string, unknown>): string {
  // Простая подстановка `{{name}}` из options, иначе сам ключ.
  if (!opts) return key
  return key.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = opts[name]
    return value == null ? '' : String(value)
  })
}

/** Как `t` из react-i18next (упрощённо). */
export function useTranslation(_ns?: string): {
  t: (key: string, defaultValueOrOpts?: string | Record<string, unknown>) => string
  i18n: { language: string }
} {
  return {
    t: (key, defaultValueOrOpts) => {
      if (typeof defaultValueOrOpts === 'string') {
        return defaultValueOrOpts
      }
      if (defaultValueOrOpts && typeof defaultValueOrOpts === 'object') {
        const fromDefault =
          typeof defaultValueOrOpts.defaultValue === 'string'
            ? defaultValueOrOpts.defaultValue
            : null
        return formatKey(fromDefault ?? key, defaultValueOrOpts)
      }
      return key
    },
    i18n: { language: 'ru' },
  }
}
