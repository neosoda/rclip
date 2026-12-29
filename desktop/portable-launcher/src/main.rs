#![windows_subsystem = "windows"]
// Windows x64 standalone launcher. The ZIP payload is appended after the PE,
// followed by an 8-byte LE payload size, a 32-byte SHA-256 and the format marker.
use sha2::{Digest, Sha256};
use std::{
    env, fs::{self, File, OpenOptions}, io::{self, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf}, process::Command,
};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const MAGIC: &[u8; 8] = b"RCLIPG01";
const FOOTER: u64 = 48;
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn invalid(message: &str) -> io::Error { io::Error::new(io::ErrorKind::InvalidData, message) }

// Seek offsets in a ZIP are relative to the beginning of the ZIP, not the PE.
struct Segment { file: File, start: u64, len: u64, pos: u64 }
impl Read for Segment {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        let n = out.len().min((self.len - self.pos) as usize);
        let got = self.file.read(&mut out[..n])?;
        self.pos += got as u64;
        Ok(got)
    }
}
impl Seek for Segment {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let next = match to {
            SeekFrom::Start(n) => i128::from(n),
            SeekFrom::Current(n) => i128::from(self.pos) + i128::from(n),
            SeekFrom::End(n) => i128::from(self.len) + i128::from(n),
        };
        if next < 0 || next > i128::from(self.len) { return Err(invalid("Position d'archive invalide.")); }
        let next = next as u64;
        self.file.seek(SeekFrom::Start(self.start + next))?;
        self.pos = next;
        Ok(next)
    }
}

fn read_package(exe: &Path) -> Result<(Segment, [u8;32])> {
    let mut file = File::open(exe)?;
    let end = file.metadata()?.len();
    if end <= FOOTER { return Err(invalid("Pack RclipGUI incomplet.").into()); }
    file.seek(SeekFrom::End(-(FOOTER as i64)))?;
    let mut size = [0;8]; let mut hash = [0;32]; let mut magic = [0;8];
    file.read_exact(&mut size)?; file.read_exact(&mut hash)?; file.read_exact(&mut magic)?;
    let len = u64::from_le_bytes(size);
    if &magic != MAGIC || len == 0 || len >= end - FOOTER { return Err(invalid("Format de pack invalide.").into()); }
    let start = end - FOOTER - len;
    file.seek(SeekFrom::Start(start))?;
    Ok((Segment {file,start,len,pos:0},hash))
}

fn grant_webview_access(folder: &Path) -> Result<()> {
    // Microsoft requires these ACLs for fixed WebView2 >=120 on Windows 10.
    let system = PathBuf::from(env::var_os("SystemRoot").ok_or("SystemRoot introuvable.")?);
    let status = Command::new(system.join("System32").join("icacls.exe"))
        .arg(folder).arg("/grant").arg("*S-1-15-2-2:(OI)(CI)(RX)")
        .arg("*S-1-15-2-1:(OI)(CI)(RX)").arg("/T").arg("/Q")
        .creation_flags(CREATE_NO_WINDOW).status()?;
    if !status.success() { return Err("Impossible de préparer les permissions de WebView2.".into()); }
    Ok(())
}

fn extract(mut segment: Segment, hash: [u8;32], staging: &Path) -> Result<()> {
    // Verify the exact ZIP before unpacking. This is a corruption check, not a publisher signature.
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1024*1024];
    loop {
        let n = segment.read(&mut buf)?;
        if n == 0 { break; }
        hasher.update(&buf[..n]);
    }
    if hasher.finalize()[..] != hash[..] { return Err(invalid("Le pack RclipGUI est corrompu (SHA-256).").into()); }
    segment.seek(SeekFrom::Start(0))?;
    let mut archive = zip::ZipArchive::new(segment)?;
    fs::create_dir_all(staging)?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index)?;
        let name = entry.enclosed_name().ok_or_else(|| invalid("Chemin d'archive dangereux."))?;
        if entry.unix_mode().is_some_and(|mode| mode & 0o170000 == 0o120000) {
            return Err(invalid("Lien symbolique interdit dans le pack.").into());
        }
        let target = staging.join(name);
        if entry.is_dir() {
            fs::create_dir_all(&target)?;
        } else {
            if let Some(parent) = target.parent() { fs::create_dir_all(parent)?; }
            let mut out = OpenOptions::new().write(true).create_new(true).open(&target)?;
            io::copy(&mut entry, &mut out)?;
        }
    }
    if !staging.join("RclipGUI-app.exe").is_file()
        || !staging.join("webview2").join("msedgewebview2.exe").is_file()
        || !staging.join("payload").join("engine").join("rclip.exe").is_file() {
        return Err(invalid("Composants obligatoires absents du pack.").into());
    }
    grant_webview_access(&staging.join("webview2"))?;
    let mut marker = File::create(staging.join(".complete"))?;
    marker.write_all(&hash)?;
    marker.sync_all()?;
    Ok(())
}

fn run() -> Result<()> {
    let (segment, hash) = read_package(&env::current_exe()?)?;
    let key: String = hash.iter().map(|n| format!("{n:02x}")).collect();
    let base = PathBuf::from(env::var_os("LOCALAPPDATA").ok_or("Profil utilisateur introuvable.")?)
        .join("RclipGUI").join("portable-cache");
    fs::create_dir_all(&base)?;
    let dest = base.join(&key);
    // A per-payload lock prevents concurrent partial extractions.
    let lock = OpenOptions::new().read(true).write(true).create(true).truncate(false)
        .open(base.join(format!("{key}.lock")))?;
    lock.lock()?;
    let ready = fs::read(dest.join(".complete")).is_ok_and(|bytes| bytes == hash)
        && dest.join("RclipGUI-app.exe").is_file()
        && dest.join("webview2").join("msedgewebview2.exe").is_file()
        && dest.join("payload").join("engine").join("rclip.exe").is_file();
    if !ready {
        let staging = base.join(format!("{key}.partial"));
        if staging.exists() { fs::remove_dir_all(&staging)?; }
        let result = extract(segment, hash, &staging);
        if let Err(error) = result { let _ = fs::remove_dir_all(&staging); return Err(error); }
        if dest.exists() { fs::remove_dir_all(&dest)?; }
        fs::rename(&staging, &dest)?;
    }
    drop(lock);
    let mut command = Command::new(dest.join("RclipGUI-app.exe"));
    command.current_dir(&dest)
        .env("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", dest.join("webview2"))
        .args(env::args_os().skip(1));
    command.spawn()?;
    Ok(())
}

#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(hwnd: *mut std::ffi::c_void, text: *const u16, caption: *const u16, flags: u32) -> i32;
}
fn main() {
    if let Err(error) = run() {
        let text: Vec<u16> = format!("Impossible de démarrer RclipGUI.\n\n{error}").encode_utf16().chain([0]).collect();
        let caption: Vec<u16> = "RclipGUI".encode_utf16().chain([0]).collect();
        unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), caption.as_ptr(), 0x10); }
        std::process::exit(1);
    }
}
