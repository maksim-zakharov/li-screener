//! Live-проверки BybitFX против реального api2/ws2 Bybit.
//!
//! ```bash
//! cargo test --manifest-path src-tauri/Cargo.toml -- --ignored --nocapture bybitfx_live
//! ```

use std::time::Duration;

use crate::bybitfx_client::BybitFxClient;

fn live_client() -> BybitFxClient {
    BybitFxClient::new().expect("BybitFX client")
}

#[tokio::test]
#[ignore]
async fn bybitfx_live_catalog() {
    let client = live_client();
    let list = client
        .instruments()
        .await
        .unwrap_or_else(|e| panic!("BybitFX каталог недоступен: {e}"));
    assert!(!list.is_empty(), "каталог BybitFX пуст");
    assert!(
        list.iter().any(|i| i.symbol == "XAUUSD+"),
        "в каталоге нет XAUUSD+"
    );
    assert!(
        list.iter().any(|i| i.symbol == "TSLA"),
        "в каталоге нет TSLA"
    );
    let groups: Vec<&str> = list.iter().map(|i| i.group.as_str()).collect();
    assert!(groups.iter().any(|g| *g == "Forex"), "нет группы Forex");
    assert!(groups.iter().any(|g| *g == "Metals"), "нет группы Metals");
    assert!(groups.iter().any(|g| *g == "Stocks"), "нет группы Stocks");
}

#[tokio::test]
#[ignore]
async fn bybitfx_live_swap() {
    let client = live_client();
    let swap = client
        .swap("XAUUSD+")
        .await
        .unwrap_or_else(|e| panic!("BybitFX swap недоступен: {e}"))
        .unwrap_or_else(|| panic!("BybitFX swap XAUUSD+ пуст"));
    assert!(swap.swap_long.is_finite(), "swapLong не число");
    assert!(swap.swap_short.is_finite(), "swapShort не число");
}

#[tokio::test]
#[ignore]
async fn bybitfx_live_candles() {
    let client = live_client();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    for symbol in ["XAUUSD+", "TSLA"] {
        let bars = client
            .candles(symbol, "15m", now - 6 * 3600, now)
            .await
            .unwrap_or_else(|e| panic!("BybitFX candles {symbol}: {e}"));
        assert!(!bars.is_empty(), "нет 15m свечей {symbol}");
        for bar in &bars {
            assert!(
                bar.time > 1_000_000_000 && bar.time < 10_000_000_000,
                "время не в секундах"
            );
            assert!(bar.close > 0.0, "close свечи {symbol}");
        }
        for pair in bars.windows(2) {
            assert!(
                pair[0].time <= pair[1].time,
                "свечи {symbol} не по возрастанию"
            );
        }
    }
}

#[tokio::test]
#[ignore]
async fn bybitfx_live_ws_quotes() {
    let client = live_client();
    client.ensure_started();
    let symbol = client
        .resolve_symbol("XAUUSD+")
        .await
        .unwrap_or_else(|e| panic!("resolve XAUUSD+: {e}"));
    client.subscribe_quotes_symbol(&symbol);
    let mut rx = client.subscribe_quote_bus();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(20);
    loop {
        let left = deadline.saturating_duration_since(tokio::time::Instant::now());
        if left.is_zero() {
            panic!("BybitFX WS quotes: нет bid/ask по {symbol} за 20с");
        }
        match tokio::time::timeout(left, rx.recv()).await {
            Ok(Ok(quote))
                if quote.symbol == symbol && (quote.bid.is_some() || quote.ask.is_some()) =>
            {
                return;
            }
            Ok(Ok(_)) => {}
            Ok(Err(e)) => panic!("BybitFX WS quotes bus: {e}"),
            Err(_) => panic!("BybitFX WS quotes: нет bid/ask по {symbol} за 20с"),
        }
    }
}

#[tokio::test]
#[ignore]
async fn bybitfx_live_ws_candles() {
    let client = live_client();
    client.ensure_started();
    let symbol = client
        .subscribe_candles_symbol("XAUUSD+", "15m")
        .await
        .unwrap_or_else(|e| panic!("subscribe candles: {e}"));
    let mut rx = client.subscribe_candle_bus();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(25);
    loop {
        let left = deadline.saturating_duration_since(tokio::time::Instant::now());
        if left.is_zero() {
            panic!("BybitFX WS candles: нет бара {symbol} 15m за 25с");
        }
        match tokio::time::timeout(left, rx.recv()).await {
            Ok(Ok(bar))
                if bar.symbol == symbol
                    && bar.close > 0.0
                    && bar.high >= bar.low
                    && bar.time > 0 =>
            {
                return;
            }
            Ok(Ok(_)) => {}
            Ok(Err(e)) => panic!("BybitFX WS candles bus: {e}"),
            Err(_) => panic!("BybitFX WS candles: нет бара {symbol} 15m за 25с"),
        }
    }
}
