# LI Screener

Фронтенд-шаблон на **React + TypeScript + Vite + Tailwind CSS**.

UI-кит, токены и дизайн перенесены из [smartmoney-client](https://github.com/maksim-zakharov/smartmoney-client) (crypto-spreads.com): shadcn/ui new-york + Radix, BDS-токены, dark theme.

Роутинг через `HashRouter` — подходит для GitHub Pages.

## cTrader / FXPRO в Tauri

В desktop-сборке (`npm run tauri:dev`) поднимается локальный hub на `rust-ctrader-connector`:
котировки WS + свечи REST для ног `FXPRO:*`. Связки MOEX↔FXPRO появляются только в оболочке Tauri
(список Forex на `/#/arbitrages`).

Внутренние Rust-крейты (`rust-*-connector`) подключаются локальным `path` к соседним репозиториям.

`CTRADER_CLIENT_ID` / `CTRADER_CLIENT_SECRET` **вшиваются в бинарь при сборке** (`src-tauri/build.rs`):
из env или из `.env` / `src-tauri/.env`. После смены кредов — пересобрать Tauri.
Сессия: `app_data/ctrader-session.json` (или `CTRADER_SESSION_PATH`).  
OAuth: invoke `ctrader_oauth_login` (redirect `http://127.0.0.1:18765/callback` в Open API portal).

## Диагностика хабов

В шапке Tauri и в Настройках есть **Диагностика**: старт локальных хабов (FXPRO, BybitFX, MT5, …),
Rust-probe health и отдельная проверка, достучался ли WebView до `127.0.0.1`. Отчёт можно скопировать.

## Скрипты

```bash
npm install
npm run dev      # локальная разработка
npm run build    # production-сборка в dist/
npm run preview  # превью сборки
```

## UI-кит

Компоненты: `@max89701/react-bybit-uikit` (обёртки скринера: `src/components/ui/app-header`, `dialog`, `mobile-bottom-nav`)  
Стили и design tokens: `@max89701/react-bybit-uikit/styles.css` + `src/index.css`  
Тема: `@max89701/react-bybit-uikit/theme-provider` (по умолчанию `dark`)

## TradingView Charting Library

Скопируй пакет библиотеки в **обе** папки (как в smartmoney-client):

| Папка | Зачем |
|-------|--------|
| `public/assets/charting_library/` | статика для `library_path` |
| `src/assets/charting_library/` | `import { widget }` и типы |

```ts
import { widget } from '@/assets/charting_library'
import { CHARTING_LIBRARY_PATH } from '@/lib/charting-library-path'
// library_path: CHARTING_LIBRARY_PATH
```

## Деплой

При пуше в `main` GitHub Actions собирает проект и публикует `dist/` на GitHub Pages.
Локально пакеты `@max89701/*` берутся из `file:../scalp-libs/packages/...`.
В CI `scripts/ci-use-github-packages.mjs` переключает их на `@maksim-zakharov/*` из GitHub Packages.

URL: `https://maksim-zakharov.github.io/li-screener/`

В настройках репозитория: **Settings → Pages → Source: GitHub Actions**.
