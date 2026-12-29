#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet, fs, io::{self, Cursor, Read}, path::{Path, PathBuf},
    process::{Command, Stdio}, sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}},
    thread, time::Duration,
};
use tauri::{Emitter, Manager, State};

#[derive(Clone, Default)]
struct EngineState(Arc<Inner>);
#[derive(Default)]
struct Inner {
    job: Mutex<Option<Arc<AtomicBool>>>,
    results: Mutex<HashSet<String>>,
}
struct JobGuard(EngineState);
impl Drop for JobGuard {
    fn drop(&mut self) {
        if let Ok(mut job) = self.0.0.job.lock() { *job = None; }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    folder: String,
    executable: String,
    query: String,
    reference: String,
    negative: String,
    limit: usize,
    skip_index: bool,
    index_only: bool,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Match { filepath: String, score: f64 }

// The installed resource tree is immutable; rclip keeps its model cache and database
// in a writable per-user directory. Development uses the same prepared payload.
fn payload_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    if let Ok(dir) = app.path().resource_dir() {
        let p = dir.join("payload");
        if p.join("engine").join("rclip.exe").is_file() { return Some(p); }
    }
    #[cfg(debug_assertions)]
    {
        let p = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("payload");
        if p.join("engine").join("rclip.exe").is_file() { return Some(p); }
    }
    None
}

const MODEL_FILES: &[&str] = &[
    "ViT-B-32-256-datacomp_s34b_b86k/visual.onnx",
    "ViT-B-32-256-datacomp_s34b_b86k/textual.onnx",
    "tokenizer/bpe_simple_vocab_16e6.txt.gz",
    "LICENSE", "OPENAI-CLIP-MIT.txt", "README.md", "THIRD_PARTY_NOTICES.md",
];

fn prepare_model(app: &tauri::AppHandle, cancel: &AtomicBool) -> Result<Option<PathBuf>, String> {
    let Some(payload) = payload_dir(app) else { return Ok(None); };
    let source = payload.join("model");
    let dest = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("rclip");
    for relative in MODEL_FILES {
        if cancel.load(Ordering::Relaxed) { return Err("Opération annulée.".into()); }
        let from = source.join(relative);
        let to = dest.join(relative);
        let len = fs::metadata(&from).map_err(|e| format!("Modèle embarqué incomplet ({relative}) : {e}"))?.len();
        if fs::metadata(&to).is_ok_and(|m| m.is_file() && m.len() == len) { continue; }
        fs::create_dir_all(to.parent().ok_or("Chemin de modèle invalide.")?).map_err(|e| e.to_string())?;
        let _ = app.emit("engine-progress", format!("Préparation locale : {relative}\n"));
        let temp = to.with_extension(format!("neoclip-{}.partial", std::process::id()));
        let copied = (|| -> Result<(), String> {
            fs::copy(&from, &temp).map_err(|e| e.to_string())?;
            if cancel.load(Ordering::Relaxed) { return Err("Opération annulée.".into()); }
            fs::File::options().write(true).open(&temp).and_then(|f| f.sync_all()).map_err(|e| e.to_string())?;
            if fs::rename(&temp, &to).is_err() {
                if fs::metadata(&to).is_ok_and(|m| m.is_file() && m.len() == len) { return Ok(()); }
                return Err(format!("Impossible d'installer le modèle local : {relative}"));
            }
            Ok(())
        })();
        let _ = fs::remove_file(&temp);
        copied?;
    }
    Ok(Some(dest))
}

fn engine_path(app: &tauri::AppHandle, configured: &str) -> Result<PathBuf, String> {
    let name = if cfg!(windows) { "rclip.exe" } else { "rclip" };
    let valid = |p: &Path| p.is_absolute() && p.is_file();
    if !configured.is_empty() {
        let p = PathBuf::from(configured);
        return if valid(&p) { Ok(p) } else { Err("Binaire rclip introuvable.".into()) };
    }
    if let Some(payload) = payload_dir(app) {
        let p = payload.join("engine").join(name);
        if valid(&p) { return Ok(p); }
    }
    let beside = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join(name)));
    if let Some(p) = beside.filter(|p| valid(p)) { return Ok(p); }
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            let p = dir.join(name);
            if valid(&p) { return Ok(p); }
        }
    }
    Err("rclip introuvable. Installez rclip ou sélectionnez rclip.exe dans les paramètres.".into())
}

fn arguments(r: &Request) -> Result<Vec<String>, String> {
    if r.index_only { return Ok(vec!["--index-only".into()]); }
    let query = r.query.trim();
    let reference = r.reference.trim();
    let negative = r.negative.trim();
    if query.is_empty() && reference.is_empty() { return Err("Saisissez une recherche ou choisissez une image.".into()); }
    if !reference.is_empty() && (!Path::new(reference).is_absolute() || !Path::new(reference).is_file()) {
        return Err("Image de référence introuvable.".into());
    }
    // Do not fetch remote reference images from this local-first GUI.
    for value in [query, negative] {
        let value = value.to_ascii_lowercase();
        if value.contains("http://") || value.contains("https://") {
            return Err("Les URL distantes ne sont pas prises en charge dans cette interface.".into());
        }
    }
    if !(1..=1000).contains(&r.limit) { return Err("Limite invalide (1–1000).".into()); }
    let mut args = vec!["--json".into(), "--top".into(), r.limit.to_string()];
    if r.skip_index { args.push("--no-indexing".into()); }
    if !query.is_empty() && !reference.is_empty() { args.push(format!("--add={reference}")); }
    if !negative.is_empty() { args.push(format!("--subtract={negative}")); }
    args.push("--".into());
    args.push(if query.is_empty() { reference.into() } else { query.into() });
    Ok(args)
}

fn parse_matches(raw: &[u8]) -> Result<Vec<Match>, String> {
    let matches: Vec<Match> = serde_json::from_slice(raw).map_err(|e| format!("Réponse JSON invalide de rclip : {e}"))?;
    if matches.iter().any(|m| !Path::new(&m.filepath).is_absolute() || !m.score.is_finite()) {
        return Err("rclip a renvoyé un résultat invalide.".into());
    }
    Ok(matches)
}

// Indicatif hides its progress bar when stderr is a pipe. Give the official
// engine a real terminal for index-only; keep JSON search on ordinary pipes.
fn run_index_terminal(app: &tauri::AppHandle, executable: &Path, folder: &Path, data_dir: Option<&Path>, cancel: &AtomicBool) -> Result<(), String> {
    use portable_pty::{native_pty_system, CommandBuilder, PtySize};
    let pair = native_pty_system().openpty(PtySize { rows: 24, cols: 120, pixel_width: 0, pixel_height: 0 })
        .map_err(|e| format!("Console d'indexation indisponible : {e}"))?;
    let mut cmd = CommandBuilder::new(executable.as_os_str());
    cmd.arg("--index-only");
    cmd.cwd(folder.as_os_str());
    cmd.env("TERM", "xterm-256color");
    cmd.env("NO_COLOR", "1");
    if let Some(dir) = data_dir { cmd.env("RCLIP_DATADIR", dir.as_os_str()); }
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let mut child = pair.slave.spawn_command(cmd).map_err(|e| format!("Impossible de démarrer l'indexation : {e}"))?;
    drop(pair.slave);
    let handle = app.clone();
    let logs = thread::spawn(move || {
        let mut tail = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            match reader.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    tail.extend_from_slice(&chunk[..n]);
                    if tail.len() > 16384 { tail.drain(..tail.len() - 16384); }
                    // PTY writes can split UTF-8 characters. Progress counters are ASCII.
                    let _ = handle.emit("engine-progress", String::from_utf8_lossy(&chunk[..n]).into_owned());
                }
            }
        }
        String::from_utf8_lossy(&tail).into_owned()
    });
    let status = loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            break child.wait();
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => thread::sleep(Duration::from_millis(100)),
            Err(e) => { let _ = child.kill(); let _ = child.wait(); break Err(e); }
        }
    };
    drop(child);
    drop(pair.master);
    let tail = logs.join().unwrap_or_default();
    if cancel.load(Ordering::Relaxed) { return Err("Opération annulée.".into()); }
    let status = status.map_err(|e| e.to_string())?;
    if !status.success() { return Err(format!("L'indexation a échoué ({status}).\n{tail}")); }
    Ok(())
}

fn execute(app: tauri::AppHandle, state: EngineState, request: Request, cancel: Arc<AtomicBool>) -> Result<Vec<Match>, String> {
    let _guard = JobGuard(state.clone());
    let folder = PathBuf::from(&request.folder);
    if !folder.is_absolute() || !folder.is_dir() { return Err("Sélectionnez un dossier accessible.".into()); }
    let mut request = request;
    // Validate before doing any potentially expensive indexing.
    arguments(&request)?;
    let executable = engine_path(&app, &request.executable)?;
    let _ = app.emit("engine-stage", "preparing");
    let data_dir = prepare_model(&app, &cancel)?;
    if cancel.load(Ordering::Relaxed) { return Err("Opération annulée.".into()); }
    if request.index_only || !request.skip_index {
        let _ = app.emit("engine-stage", "indexing");
        run_index_terminal(&app, &executable, &folder, data_dir.as_deref(), &cancel)?;
        let _ = app.emit("engine-stage", "index-finished");
        if request.index_only { return Ok(Vec::new()); }
        request.skip_index = true;
    }
    if cancel.load(Ordering::Relaxed) { return Err("Opération annulée.".into()); }
    let _ = app.emit("engine-stage", "searching");
    let args = arguments(&request)?;
    let mut command = Command::new(executable);
    if let Some(dir) = data_dir { command.env("RCLIP_DATADIR", dir); }
    command.args(args).current_dir(folder).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    let mut child = command.spawn().map_err(|e| format!("Impossible de démarrer rclip : {e}"))?;
    let mut stdout = child.stdout.take().expect("piped stdout");
    let mut stderr = child.stderr.take().expect("piped stderr");
    let output = thread::spawn(move || {
        let mut bytes = Vec::new();
        // Drain output but avoid an unbounded allocation if a wrong binary is configured.
        let mut chunk = [0u8; 8192];
        loop {
            let n = stdout.read(&mut chunk)?;
            if n == 0 { break; }
            if bytes.len() + n > 16 * 1024 * 1024 {
                return Err(io::Error::other("rclip output exceeds 16 MiB"));
            }
            bytes.extend_from_slice(&chunk[..n]);
        }
        Ok::<_, io::Error>(bytes)
    });
    let logs = thread::spawn(move || {
        let mut tail = String::new();
        let mut chunk = [0u8; 4096];
        loop {
            match stderr.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let s = String::from_utf8_lossy(&chunk[..n]);
                    tail.push_str(&s);
                    if tail.len() > 8192 {
                        let mut start = tail.len() - 8192;
                        while !tail.is_char_boundary(start) { start += 1; }
                        tail.drain(..start);
                    }
                    let _ = app.emit("engine-progress", s.into_owned());
                }
            }
        }
        tail
    });
    let status = loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            break child.wait();
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => thread::sleep(Duration::from_millis(100)),
            Err(e) => { let _ = child.kill(); let _ = child.wait(); break Err(e); }
        }
    };
    let raw = output.join().map_err(|_| "Lecture de rclip interrompue.".to_string())?.map_err(|e| e.to_string())?;
    let tail = logs.join().unwrap_or_default();
    if cancel.load(Ordering::Relaxed) { return Err("Opération annulée.".into()); }
    let status = status.map_err(|e| e.to_string())?;
    if !status.success() { return Err(format!("rclip a échoué ({status}).\n{tail}")); }
    let results = parse_matches(&raw)?;
    *state.0.results.lock().map_err(|_| "État interne indisponible.")? = results.iter().map(|m| m.filepath.clone()).collect();
    Ok(results)
}

#[tauri::command]
async fn run_engine(app: tauri::AppHandle, state: State<'_, EngineState>, request: Request) -> Result<Vec<Match>, String> {
    let state = state.inner().clone();
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut job = state.0.job.lock().map_err(|_| "État interne indisponible.")?;
        if job.is_some() { return Err("Une opération est déjà en cours.".into()); }
        *job = Some(cancel.clone());
    }
    tauri::async_runtime::spawn_blocking(move || execute(app, state, request, cancel))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn cancel_engine(state: State<'_, EngineState>) -> Result<(), String> {
    if let Some(cancel) = state.inner().0.job.lock().map_err(|_| "État interne indisponible.")?.as_ref() {
        cancel.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
fn locate_engine(app: tauri::AppHandle, executable: String) -> Result<String, String> {
    engine_path(&app, &executable).map(|p| p.to_string_lossy().into_owned())
}

fn checked_result(state: &EngineState, path: &str) -> Result<PathBuf, String> {
    if !state.0.results.lock().map_err(|_| "État interne indisponible.")?.contains(path) {
        return Err("Ce fichier ne fait pas partie des résultats actuels.".into());
    }
    let p = PathBuf::from(path);
    let ext = p.extension().and_then(|v| v.to_str()).unwrap_or("").to_ascii_lowercase();
    const FORMATS: &[&str] = &["jpg","jpeg","png","webp","tiff","tif","bmp","gif","jp2","jxl","pnm","pbm","pgm","ppm","heic","heif","3fr","arw","cr2","cr3","dng","erf","iiq","mos","mrw","nef","nrw","orf","pef","raf","rw2","srw"];
    if !p.is_absolute() || !p.is_file() || !FORMATS.contains(&ext.as_str()) { return Err("Image inaccessible ou format non pris en charge.".into()); }
    Ok(p)
}

#[tauri::command]
async fn thumbnail(state: State<'_, EngineState>, path: String, size: u32) -> Result<String, String> {
    let p = checked_result(state.inner(), &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut reader = image::ImageReader::open(p).map_err(|e| e.to_string())?.with_guessed_format().map_err(|e| e.to_string())?;
        let mut limits = image::Limits::default();
        limits.max_alloc = Some(128 * 1024 * 1024);
        limits.max_image_width = Some(20000);
        limits.max_image_height = Some(20000);
        reader.limits(limits);
        let image = reader.decode().map_err(|e| e.to_string())?;
        let size = size.clamp(120, 1200);
        let thumb = image.thumbnail(size, size).to_rgb8();
        let mut bytes = Cursor::new(Vec::new());
        thumb.write_to(&mut bytes, image::ImageFormat::Jpeg).map_err(|e| e.to_string())?;
        Ok(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes.into_inner())))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_result(state: State<'_, EngineState>, path: String, reveal: bool) -> Result<(), String> {
    let p = checked_result(state.inner(), &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        if reveal {
            #[cfg(windows)]
            { Command::new("explorer.exe").arg(format!("/select,{}", p.display())).spawn().map_err(|e| e.to_string())?; }
            #[cfg(not(windows))]
            { open::that(p.parent().ok_or("Dossier parent introuvable.")?).map_err(|e| e.to_string())?; }
        } else { open::that(p).map_err(|e| e.to_string())?; }
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

#[derive(Serialize, Default)]
struct ExportReport { copied: usize, skipped: usize, errors: Vec<String> }

fn copy_unique(source: &Path, destination: &Path) -> io::Result<bool> {
    let mut input = fs::File::open(source)?;
    let mut output = match fs::OpenOptions::new().write(true).create_new(true).open(destination) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Ok(false),
        Err(e) => return Err(e),
    };
    let result = io::copy(&mut input, &mut output).and_then(|_| output.sync_all());
    drop(output);
    if let Err(e) = result { let _ = fs::remove_file(destination); return Err(e); }
    Ok(true)
}

#[tauri::command]
async fn export_results(state: State<'_, EngineState>, paths: Vec<String>, destination: String) -> Result<ExportReport, String> {
    if paths.len() > 1000 { return Err("Trop de fichiers.".into()); }
    let dest = PathBuf::from(destination);
    if !dest.is_absolute() || !dest.is_dir() { return Err("Dossier de destination inaccessible.".into()); }
    let inputs: Vec<_> = paths.iter().map(|p| checked_result(state.inner(), p)).collect();
    tauri::async_runtime::spawn_blocking(move || {
        let mut report = ExportReport::default();
        for input in inputs {
            let p = match input { Ok(p) => p, Err(e) => { report.errors.push(e); continue; } };
            let Some(name) = p.file_name() else { continue; };
            match copy_unique(&p, &dest.join(name)) {
                Ok(true) => report.copied += 1,
                Ok(false) => report.skipped += 1,
                Err(e) => report.errors.push(format!("{} : {e}", p.display())),
            }
        }
        Ok(report)
    }).await.map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .manage(EngineState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![run_engine, cancel_engine, locate_engine, thumbnail, open_result, export_results])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<EngineState>();
                if let Ok(job) = state.inner().0.job.lock() {
                    if let Some(cancel) = job.as_ref() {
                        api.prevent_close();
                        cancel.store(true, Ordering::Relaxed);
                        let _ = window.emit("engine-progress", "Annulation en cours. Fermez la fenêtre après l'arrêt.");
                    }
                };
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running NeoClip");
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request() -> Request {
        Request { folder: String::new(), executable: String::new(), query: "cat on a sofa".into(), reference: String::new(), negative: "dog".into(), limit: 50, skip_index: true, index_only: false }
    }
    #[test]
    fn search_arguments_are_not_shell_commands() {
        let mut r = request();
        r.query = "--help & echo hello".into();
        assert_eq!(arguments(&r).unwrap(), vec!["--json", "--top", "50", "--no-indexing", "--subtract=dog", "--", "--help & echo hello"]);
    }
    #[test]
    fn index_only_ignores_search_options() {
        let mut r = request(); r.index_only = true;
        assert_eq!(arguments(&r).unwrap(), vec!["--index-only"]);
    }
    #[test]
    fn rejects_empty_search_and_invalid_limit() {
        let mut r = request(); r.query.clear(); assert!(arguments(&r).is_err());
        r.query = "cat".into(); r.limit = 1001; assert!(arguments(&r).is_err());
    }
    #[test]
    fn rejects_remote_images() {
        let mut r = request(); r.query = "https://example.com/image.jpg".into(); assert!(arguments(&r).is_err());
    }
    #[test]
    fn handles_json_and_rejects_relative_paths() {
        assert!(parse_matches(b"[]").unwrap().is_empty());
        assert!(parse_matches(br#"[{"filepath":"relative.jpg","score":0.4}]"#).is_err());
        assert!(parse_matches(b"not json").is_err());
        let path = if cfg!(windows) { "C:\\Photos\\chat.jpg" } else { "/photos/chat.jpg" };
        let json = serde_json::to_vec(&vec![Match { filepath: path.into(), score: 0.321 }]).unwrap();
        assert_eq!(parse_matches(&json).unwrap()[0].filepath, path);
    }
}
