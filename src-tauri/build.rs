//! Вшивает CTRADER_CLIENT_ID / CTRADER_CLIENT_SECRET в бинарь на этапе сборки.
//! Источники (по приоритету): переменные окружения → src-tauri/.env → ../.env.

fn main() {
    load_dotenv_files();
    embed_ctrader_creds();
    tauri_build::build();
}

fn load_dotenv_files() {
    // Не перезаписываем уже заданные в окружении значения.
    let _ = dotenvy::from_filename(".env");
    let _ = dotenvy::from_filename("../.env");
}

fn embed_ctrader_creds() {
    println!("cargo:rerun-if-env-changed=CTRADER_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=CTRADER_CLIENT_SECRET");
    println!("cargo:rerun-if-changed=.env");
    println!("cargo:rerun-if-changed=../.env");

    emit_rustc_env(
        "CTRADER_CLIENT_ID",
        std::env::var("CTRADER_CLIENT_ID").unwrap_or_default(),
    );
    emit_rustc_env(
        "CTRADER_CLIENT_SECRET",
        std::env::var("CTRADER_CLIENT_SECRET").unwrap_or_default(),
    );
}

fn emit_rustc_env(key: &str, value: String) {
    let value = value.trim();
    // Пустые тоже эмитим, чтобы option_env! всегда был определён на этапе компиляции.
    println!("cargo:rustc-env={key}={value}");
}
