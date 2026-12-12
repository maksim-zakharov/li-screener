/**
 * Минимальный stub react-i18next: ключ → ключ (UI на русском в коде).
 */
export function useTranslation(_ns?: string): {
  t: (key: string, defaultValue?: string) => string
  i18n: { language: string }
} {
  return {
    t: (key: string, defaultValue?: string) => defaultValue ?? key,
    i18n: { language: 'ru' },
  }
}
