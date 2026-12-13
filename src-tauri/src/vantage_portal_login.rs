//! Браузерный логин Client Portal (email/password → xtoken).
//!
//! Portal REST из non-browser режется FEC/WAF + NECaptcha. WebView2 проходит
//! challenge; после «Войти» читаем cookie `xtoken` и JWT `sub` (= crmUserId).

use rust_vantage_connector::jwt_sub;
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::time::{sleep, Duration};

/// Результат webview-логина.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortalBrowserLoginResult {
    /// xtoken / userToken.
    pub user_token: String,
    /// CRM user id (JWT sub).
    pub crm_user_id: String,
}

/**
 * Открыть окно portal, ввести email/password, дождаться cookie xtoken.
 */
#[tauri::command]
pub async fn vantage_portal_browser_login(
    app: AppHandle,
    portal_base: String,
    email: String,
    password: String,
) -> Result<PortalBrowserLoginResult, String> {
    let email = email.trim().to_string();
    let password = password.trim().to_string();
    if email.is_empty() || password.is_empty() {
        return Err("Нужны email и password".into());
    }
    let base = portal_base.trim_end_matches('/').to_string();
    let login_url = format!("{base}/login");
    let parsed = login_url
        .parse()
        .map_err(|e| format!("portal url: {e}"))?;

    const LABEL: &str = "vantage_portal_login";
    if let Some(existing) = app.get_webview_window(LABEL) {
        let _ = existing.close();
        sleep(Duration::from_millis(200)).await;
    }

    let window = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(parsed))
        .title("Vantage — вход")
        .inner_size(980.0, 720.0)
        .center()
        .resizable(true)
        .build()
        .map_err(|e| format!("webview: {e}"))?;

    // Ждём DOM, затем заполняем форму.
    sleep(Duration::from_millis(1800)).await;
    let fill_js = build_fill_script(&email, &password);
    let _ = window.eval(&fill_js);

    let deadline = std::time::Instant::now() + Duration::from_secs(120);
    let mut last_err = String::from("таймаут ожидания xtoken");
    while std::time::Instant::now() < deadline {
        sleep(Duration::from_millis(700)).await;
        let Some(wv) = app.get_webview_window(LABEL) else {
            return Err("окно логина закрыто".into());
        };

        // Повторная попытка автозаполнения, если ещё на /login.
        let _ = wv.eval(&fill_js);

        match wv.cookies() {
            Ok(cookies) => {
                let xtoken = cookies.iter().find_map(|c| {
                    if c.name() == "xtoken" {
                        let v = c.value().trim();
                        if !v.is_empty() {
                            return Some(v.to_string());
                        }
                    }
                    None
                });
                if let Some(user_token) = xtoken {
                    let crm_user_id = jwt_sub(&user_token).unwrap_or_default();
                    let _ = wv.hide();
                    let _ = wv.close();
                    if crm_user_id.is_empty() {
                        return Err("xtoken получен, но JWT sub пуст".into());
                    }
                    return Ok(PortalBrowserLoginResult {
                        user_token,
                        crm_user_id,
                    });
                }
            }
            Err(e) => {
                last_err = format!("cookies: {e}");
                if last_err.contains("not found") || last_err.contains("closed") {
                    return Err(last_err);
                }
            }
        }
    }

    if let Some(wv) = app.get_webview_window(LABEL) {
        let _ = wv.close();
    }
    Err(format!(
        "Не удалось получить xtoken за 120с ({last_err}). Пройдите captcha в окне входа, если она появилась."
    ))
}

fn build_fill_script(email: &str, password: &str) -> String {
    let email_js = serde_json::to_string(email).unwrap_or_else(|_| "\"\"".into());
    let password_js = serde_json::to_string(password).unwrap_or_else(|_| "\"\"".into());
    format!(
        r#"(function(){{
  try {{
    if (!/\/login/i.test(location.pathname)) return;
    const email = {email_js};
    const password = {password_js};
    const setNative = (el, value) => {{
      if (!el) return;
      const proto = window.HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, value);
      else el.value = value;
      el.dispatchEvent(new Event('input', {{ bubbles: true }}));
      el.dispatchEvent(new Event('change', {{ bubbles: true }}));
    }};
    const inputs = Array.from(document.querySelectorAll('input'));
    const emailInput = inputs.find(i => i.type === 'text' || i.type === 'email' || /email/i.test(i.placeholder||''))
      || document.querySelector('#v-1-input');
    const passInput = inputs.find(i => i.type === 'password')
      || document.querySelector('#v-3-input');
    setNative(emailInput, email);
    setNative(passInput, password);
    const btn = document.querySelector('button.login-button')
      || Array.from(document.querySelectorAll('button')).find(b => /войти|sign in|log in/i.test(b.innerText||''));
    if (btn && !(window.__vantageLoginClicked)) {{
      window.__vantageLoginClicked = true;
      setTimeout(() => btn.click(), 250);
    }}
  }} catch (e) {{}}
}})()"#
    )
}
