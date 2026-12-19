// The shell does nothing but host the web build. Every feature lives in the web app, so a fix reaches the browser,
// Windows and Android together. Native capabilities (file saving, push, biometrics) are added here only where the
// device check shows the web engine cannot do the job.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running the CORTEXA Office shell");
}
