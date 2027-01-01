#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![allow(non_snake_case)]

// ==> Section 1 - Storage Types <==
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashSet, VecDeque},
    ffi::c_void,
    fs,
    io::Write,
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

/// Whether this is Markdown BBCode Dev, which runs beside the daily app and never touches its data or Windows' file types.
const IS_DEV_BUILD: bool = tauri_plugin_fuzen_dev::is_dev_build!();
const APP_IDENTIFIER: &str = if IS_DEV_BUILD {
    "com.fuzen777.markdown-bbcode.dev"
} else {
    "com.fuzen777.markdown-bbcode"
};
const APP_NAME: &str = if IS_DEV_BUILD {
    "Markdown BBCode Dev"
} else {
    "Markdown BBCode"
};
const COMPANION_PATHS: &[&str] = &["README.md", "licenses"];
const LEGACY_DATA_FOLDERS: &[&str] = &["portable-data"];

struct PendingState {
    pendingPaths: Mutex<Vec<String>>,
}

struct AppState {
    dataDirectory: PathBuf,
    otherDataDirectory: PathBuf,
    dataLocation: fuzen_launch::DataLocationKind,
    installStatus: fuzen_launch::InstallStatus,
    canUseLocalData: bool,
    writeLock: Mutex<()>,
    isPortable: bool,
    executablePath: PathBuf,
    updaterBusy: Arc<AtomicBool>,
}

#[derive(Debug, Serialize)]
struct StorageError {
    kind: String,
    message: String,
}

impl StorageError {
    fn io(error: impl std::fmt::Display) -> Self {
        Self {
            kind: "io".into(),
            message: error.to_string(),
        }
    }

    fn conflict() -> Self {
        Self {
            kind: "conflict".into(),
            message: "The file changed outside the editor. Choose which version to keep.".into(),
        }
    }

    fn missing(message: impl Into<String>) -> Self {
        Self {
            kind: "missing".into(),
            message: message.into(),
        }
    }

    fn exists(message: impl Into<String>) -> Self {
        Self {
            kind: "exists".into(),
            message: message.into(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct FileSnapshot {
    path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    canonicalPath: Option<String>,
    content: String,
    revision: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct DirectoryEntry {
    name: String,
    path: String,
    isDir: bool,
    kind: Option<String>,
    hasReadable: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct IndexedFileEntry {
    name: String,
    path: String,
    relPath: String,
    kind: String,
    isDir: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct DirectoryListing {
    root: String,
    parent: Option<String>,
    entries: Vec<DirectoryEntry>,
    truncated: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct PathKind {
    path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    canonicalPath: Option<String>,
    exists: bool,
    isDir: bool,
    kind: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct RuntimeInfo {
    version: String,
    isDev: bool,
    isPortable: bool,
    executablePath: String,
    installStatus: String,
    dataLocation: String,
    dataFolder: String,
    otherDataFolder: String,
    canUseLocalData: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    readOnlyReason: Option<String>,
}

// ==> Section 2 - Atomic File Operations <==
fn revision(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn resolveWriteTarget(path: &Path) -> PathBuf {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() {
            if let Ok(resolved) = path.canonicalize() {
                return resolved;
            }
        }
    }
    path.to_path_buf()
}

#[cfg(target_os = "windows")]
fn fileLinkCount(path: &Path) -> Option<u32> {
    use std::os::windows::io::AsRawHandle;

    #[repr(C)]
    #[derive(Default)]
    struct FileTime {
        dwLowDateTime: u32,
        dwHighDateTime: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct ByHandleFileInformation {
        dwFileAttributes: u32,
        ftCreationTime: FileTime,
        ftLastAccessTime: FileTime,
        ftLastWriteTime: FileTime,
        dwVolumeSerialNumber: u32,
        nFileSizeHigh: u32,
        nFileSizeLow: u32,
        nNumberOfLinks: u32,
        nFileIndexHigh: u32,
        nFileIndexLow: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetFileInformationByHandle(
            hFile: *mut std::ffi::c_void,
            lpFileInformation: *mut ByHandleFileInformation,
        ) -> i32;
    }

    let file = fs::File::open(path).ok()?;
    let mut info = ByHandleFileInformation::default();
    let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) };
    (ok != 0).then_some(info.nNumberOfLinks)
}

#[cfg(not(target_os = "windows"))]
fn fileLinkCount(_path: &Path) -> Option<u32> {
    None
}

fn atomicWrite(path: &Path, bytes: &[u8]) -> Result<(), StorageError> {
    let writeTarget = resolveWriteTarget(path);
    if fileLinkCount(&writeTarget).unwrap_or(1) > 1 {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .truncate(true)
            .open(&writeTarget)
            .map_err(StorageError::io)?;
        file.write_all(bytes).map_err(StorageError::io)?;
        file.sync_all().map_err(StorageError::io)?;
        return Ok(());
    }
    let parentDirectory = writeTarget
        .parent()
        .ok_or_else(|| StorageError::io("Invalid file path"))?;
    let mut temporaryFile =
        tempfile::NamedTempFile::new_in(parentDirectory).map_err(StorageError::io)?;
    temporaryFile.write_all(bytes).map_err(StorageError::io)?;
    temporaryFile
        .as_file()
        .sync_all()
        .map_err(StorageError::io)?;
    temporaryFile
        .persist(&writeTarget)
        .map_err(StorageError::io)?;
    Ok(())
}

fn readSnapshot(path: &Path) -> Result<FileSnapshot, StorageError> {
    let meta = fs::metadata(path).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            StorageError::missing("The file no longer exists.")
        } else {
            StorageError::io(error)
        }
    })?;
    if meta.is_dir() {
        return Err(StorageError::io("Selected path is a folder."));
    }
    let logicalPath = normalizeLogicalPath(path)?;
    let bytes = fs::read(&logicalPath).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            StorageError::missing("The file no longer exists.")
        } else {
            StorageError::io(error)
        }
    })?;
    let content = String::from_utf8(bytes.clone()).map_err(|_| {
        StorageError::io("This file is not UTF-8 text. Convert a copy to UTF-8 before opening it.")
    })?;
    let canonicalPath = fs::canonicalize(&logicalPath)
        .ok()
        .map(|resolved| normalizeDisplayPath(&resolved));
    Ok(FileSnapshot {
        path: normalizeDisplayPath(&logicalPath),
        canonicalPath,
        content,
        revision: revision(&bytes),
    })
}

fn writeSnapshot(
    path: &Path,
    content: &str,
    expectedRevision: Option<&str>,
) -> Result<FileSnapshot, StorageError> {
    let writeTarget = resolveWriteTarget(path);
    match fs::read(&writeTarget) {
        Ok(bytes) if expectedRevision != Some(revision(&bytes).as_str()) => {
            return Err(StorageError::conflict())
        }
        Ok(_) => (),
        Err(error)
            if error.kind() == std::io::ErrorKind::NotFound && expectedRevision.is_none() => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err(StorageError::conflict())
        }
        Err(error) => return Err(StorageError::io(error)),
    }
    atomicWrite(&writeTarget, content.as_bytes())?;
    readSnapshot(path)
}

#[tauri::command]
fn read_file(path: String) -> Result<FileSnapshot, StorageError> {
    readSnapshot(Path::new(&path))
}

const OPENED_COPIES_KEPT: usize = 20;

/// Dev only, while the interface moves to React: keeps the file as it is on disk, before this run can write to it.
/// One folder per file, without a copy when nothing changed since the last one.
fn keepOpenedCopy(copiesFolder: &Path, path: &Path) -> std::io::Result<()> {
    let bytes = fs::read(path)?;
    let fileName = path.file_name().unwrap_or_default().to_string_lossy();
    let pathKey = revision(normalizeDisplayPath(path).to_lowercase().as_bytes());
    let fileFolder = copiesFolder.join(format!("{fileName} {}", &pathKey[..8]));
    fs::create_dir_all(&fileFolder)?;
    let mut copies: Vec<PathBuf> = fs::read_dir(&fileFolder)?
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .collect();
    // Names start with the time, so they sort from oldest to newest.
    copies.sort();
    if copies
        .last()
        .is_some_and(|latest| fs::read(latest).is_ok_and(|kept| kept == bytes))
    {
        return Ok(());
    }
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    fs::write(fileFolder.join(format!("{time} {fileName}")), &bytes)?;
    let excess = (copies.len() + 1).saturating_sub(OPENED_COPIES_KEPT);
    for oldest in copies.iter().take(excess) {
        fs::remove_file(oldest)?;
    }
    Ok(())
}

#[tauri::command]
fn keep_opened_copy(state: tauri::State<AppState>, path: String) -> Result<(), StorageError> {
    if !IS_DEV_BUILD {
        return Ok(());
    }
    keepOpenedCopy(&state.dataDirectory.join("opened-copies"), Path::new(&path))
        .map_err(StorageError::io)
}

#[tauri::command]
fn save_file(
    state: tauri::State<AppState>,
    path: String,
    content: String,
    expectedRevision: Option<String>,
) -> Result<FileSnapshot, StorageError> {
    let _writeGuard = state.writeLock.lock().map_err(StorageError::io)?;
    writeSnapshot(Path::new(&path), &content, expectedRevision.as_deref())
}

#[tauri::command]
fn load_session(state: tauri::State<AppState>) -> Result<Option<serde_json::Value>, StorageError> {
    let sessionPath = state.dataDirectory.join("session.json");
    match fs::read(&sessionPath) {
        Ok(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(|error| {
            StorageError::io(format!(
                "Recovery data could not be read at {}: {error}",
                sessionPath.display()
            ))
        }),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(StorageError::io(error)),
    }
}

#[tauri::command]
fn save_session(
    state: tauri::State<AppState>,
    session: serde_json::Value,
) -> Result<(), StorageError> {
    let _writeGuard = state.writeLock.lock().map_err(StorageError::io)?;
    let bytes = serde_json::to_vec(&session).map_err(StorageError::io)?;
    let sessionPath = state.dataDirectory.join("session.json");
    let backupPath = state.dataDirectory.join("session-v1-backup.json");
    if session.get("version").and_then(|value| value.as_u64()) == Some(2) && !backupPath.exists() {
        if let Ok(previousBytes) = fs::read(&sessionPath) {
            if serde_json::from_slice::<serde_json::Value>(&previousBytes)
                .ok()
                .and_then(|previous| previous.get("version").and_then(|value| value.as_u64()))
                == Some(1)
            {
                atomicWrite(&backupPath, &previousBytes)?;
            }
        }
    }
    atomicWrite(&state.dataDirectory.join("session.json"), &bytes)
}

#[tauri::command]
fn take_pending_paths(state: tauri::State<PendingState>) -> Result<Vec<String>, StorageError> {
    Ok(std::mem::take(
        &mut *state.pendingPaths.lock().map_err(StorageError::io)?,
    ))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct WindowRect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

fn windowStateFlags() -> StateFlags {
    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN
}

fn intersectionArea(a: WindowRect, b: WindowRect) -> i64 {
    let left = i64::from(a.x).max(i64::from(b.x));
    let top = i64::from(a.y).max(i64::from(b.y));
    let right = (i64::from(a.x) + i64::from(a.width)).min(i64::from(b.x) + i64::from(b.width));
    let bottom = (i64::from(a.y) + i64::from(a.height)).min(i64::from(b.y) + i64::from(b.height));
    if right > left && bottom > top {
        (right - left) * (bottom - top)
    } else {
        0
    }
}

fn resolveRescuedWindowRect(
    current: WindowRect,
    workAreas: &[WindowRect],
    primaryWorkArea: Option<WindowRect>,
) -> Option<WindowRect> {
    if workAreas.is_empty() {
        return None;
    }

    let titleHeight = current.height.min(40);
    let minTitleOverlapW = i64::from(current.width.min(120));
    let minTitleOverlapH = i64::from(titleHeight.min(24));

    let currentTop = i64::from(current.y);
    let currentLeft = i64::from(current.x);
    let currentRight = currentLeft + i64::from(current.width);
    let titleBottom = currentTop + i64::from(titleHeight);

    let safelyVisible = workAreas.iter().any(|area| {
        let areaLeft = i64::from(area.x);
        let areaTop = i64::from(area.y);
        let areaRight = areaLeft + i64::from(area.width);
        let areaBottom = areaTop + i64::from(area.height);

        let overlapW = (currentRight.min(areaRight) - currentLeft.max(areaLeft)).max(0);
        let overlapH = (titleBottom.min(areaBottom) - currentTop.max(areaTop)).max(0);
        let fitsSize = current.width <= area.width.saturating_add(16)
            && current.height <= area.height.saturating_add(16);
        let topReachable =
            currentTop >= areaTop - 8 && currentTop + minTitleOverlapH <= areaBottom + 8;

        overlapW >= minTitleOverlapW && overlapH >= minTitleOverlapH && fitsSize && topReachable
    });
    if safelyVisible {
        return None;
    }

    let mut bestArea = None;
    let mut bestOverlap = 0i64;
    for area in workAreas {
        let areaOverlap = intersectionArea(current, *area);
        if areaOverlap > bestOverlap {
            bestOverlap = areaOverlap;
            bestArea = Some(*area);
        }
    }

    let target = bestArea.or(primaryWorkArea).unwrap_or(workAreas[0]);
    let targetWidth = if target.width >= 720 {
        current.width.clamp(720, target.width)
    } else {
        current.width.min(target.width.max(1))
    };
    let targetHeight = if target.height >= 480 {
        current.height.clamp(480, target.height)
    } else {
        current.height.min(target.height.max(1))
    };

    let targetLeft = i64::from(target.x);
    let targetTop = i64::from(target.y);
    let (nextX, nextY) = if bestOverlap > 0 {
        let maxX = (targetLeft + i64::from(target.width) - i64::from(targetWidth)).max(targetLeft);
        let maxY = (targetTop + i64::from(target.height) - i64::from(targetHeight)).max(targetTop);
        (
            currentLeft.clamp(targetLeft, maxX) as i32,
            currentTop.clamp(targetTop, maxY) as i32,
        )
    } else {
        let centeredX = targetLeft + (i64::from(target.width) - i64::from(targetWidth)) / 2;
        let centeredY = targetTop + (i64::from(target.height) - i64::from(targetHeight)) / 2;
        (centeredX as i32, centeredY as i32)
    };

    let rescued = WindowRect {
        x: nextX,
        y: nextY,
        width: targetWidth,
        height: targetHeight,
    };
    (rescued != current).then_some(rescued)
}

fn rescueWindowIfOffScreen(window: &tauri::WebviewWindow) {
    if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let (Ok(pos), Ok(outerSize), Ok(innerSize), Ok(monitors)) = (
        window.outer_position(),
        window.outer_size(),
        window.inner_size(),
        window.available_monitors(),
    ) else {
        return;
    };
    let monitorToRect = |monitor: &tauri::Monitor| -> WindowRect {
        let work = monitor.work_area();
        WindowRect {
            x: work.position.x,
            y: work.position.y,
            width: work.size.width,
            height: work.size.height,
        }
    };
    let workAreas: Vec<WindowRect> = monitors.iter().map(monitorToRect).collect();
    let primaryWorkArea = window
        .primary_monitor()
        .ok()
        .flatten()
        .map(|monitor| monitorToRect(&monitor));
    let current = WindowRect {
        x: pos.x,
        y: pos.y,
        width: outerSize.width,
        height: outerSize.height,
    };
    let Some(rescued) = resolveRescuedWindowRect(current, &workAreas, primaryWorkArea) else {
        return;
    };
    if rescued.width < current.width || rescued.height < current.height {
        let frameWidth = outerSize.width.saturating_sub(innerSize.width);
        let frameHeight = outerSize.height.saturating_sub(innerSize.height);
        let nextInnerWidth = rescued.width.saturating_sub(frameWidth).max(320);
        let nextInnerHeight = rescued.height.saturating_sub(frameHeight).max(240);
        let _ = window.set_size(tauri::PhysicalSize::new(nextInnerWidth, nextInnerHeight));
    }
    let _ = window.set_position(tauri::PhysicalPosition::new(rescued.x, rescued.y));
}

#[tauri::command]
fn finish_close(app: tauri::AppHandle) {
    let _ = app.save_window_state(windowStateFlags());
    app.exit(0);
}

fn validateExternalUrl(url: &str) -> Result<&str, StorageError> {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("mailto:"))
    {
        return Err(StorageError::io(
            "Links must start with http://, https://, or mailto:.",
        ));
    }
    if trimmed.is_empty()
        || trimmed.chars().any(|ch| {
            ch.is_control()
                || ch.is_whitespace()
                || matches!(ch, '"' | '\'' | '<' | '>' | '[' | ']')
        })
    {
        return Err(StorageError::io("Link URL contains disallowed characters."));
    }
    Ok(trimmed)
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), StorageError> {
    let validated = validateExternalUrl(&url)?;
    #[cfg(target_os = "windows")]
    std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", validated])
        .spawn()
        .map_err(StorageError::io)?;
    #[cfg(not(target_os = "windows"))]
    let _ = validated;
    Ok(())
}

// ==> Section 2B - Folder Browser Operations <==
fn normalizeDisplayPath(path: &Path) -> String {
    let raw = path.to_string_lossy();
    if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{unc}");
    }
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        return stripped.to_owned();
    }
    raw.into_owned()
}

fn ignoredDirName(name: &str) -> bool {
    if name.starts_with('.') {
        return true;
    }
    matches!(
        name.to_ascii_lowercase().as_str(),
        "node_modules" | "target" | "__pycache__" | "portable-data" | "data"
    )
}

fn fileKind(path: &Path) -> Option<&'static str> {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())?;
    match extension.as_str() {
        "md" | "markdown" | "mdbbcode" => Some("markdown"),
        "txt" => Some("txt"),
        "bbcode" => Some("bbcode"),
        _ => None,
    }
}

fn validateFileNamePart(name: &str) -> Result<(), StorageError> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || name.ends_with([' ', '.'])
        || trimmed.chars().any(|ch| {
            ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        })
    {
        return Err(StorageError::io(
            "Enter a valid filename without invalid characters.",
        ));
    }
    Ok(())
}

fn normalizeLogicalPath(path: &Path) -> Result<PathBuf, StorageError> {
    let cleanDisplay = normalizeDisplayPath(path);
    let cleanPath = Path::new(&cleanDisplay);
    let absolute = if cleanPath.is_absolute() {
        cleanPath.to_path_buf()
    } else {
        std::env::current_dir()
            .map_err(StorageError::io)?
            .join(cleanPath)
    };
    let mut normalized = PathBuf::new();
    for component in absolute.components() {
        match component {
            Component::Prefix(_) | Component::RootDir => normalized.push(component.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                if matches!(
                    normalized.components().next_back(),
                    Some(Component::Normal(_))
                ) {
                    normalized.pop();
                }
            }
            Component::Normal(part) => normalized.push(part),
        }
    }
    Ok(normalized)
}

enum EntryTarget {
    File { isLink: bool },
    Dir,
    Skip,
}

fn classifyEntry(entryPath: &Path, fileType: fs::FileType) -> EntryTarget {
    if fileType.is_file() {
        EntryTarget::File { isLink: false }
    } else if fileType.is_dir() {
        EntryTarget::Dir
    } else if let Ok(meta) = fs::metadata(entryPath) {
        if meta.is_dir() {
            EntryTarget::Dir
        } else if meta.is_file() {
            EntryTarget::File { isLink: true }
        } else {
            EntryTarget::Skip
        }
    } else {
        EntryTarget::Skip
    }
}

fn readableFileKind(entryPath: &Path, isLink: bool) -> Option<&'static str> {
    if let Some(kind) = fileKind(entryPath) {
        return Some(kind);
    }
    if isLink {
        if let Ok(target) = entryPath.canonicalize() {
            return fileKind(&target);
        }
    }
    None
}

fn dirContainsReadable(
    dir: &Path,
    depth: usize,
    budget: &mut usize,
    visited: &mut HashSet<PathBuf>,
) -> bool {
    if *budget == 0 {
        return true;
    }
    if depth == 0 {
        return false;
    }
    if let Ok(canonical) = dir.canonicalize() {
        if !visited.insert(canonical) {
            return false;
        }
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        if *budget == 0 {
            return true;
        }
        *budget -= 1;
        let entryPath = entry.path();
        let Ok(fileType) = entry.file_type() else {
            continue;
        };
        match classifyEntry(&entryPath, fileType) {
            EntryTarget::Dir => {
                let name = entry.file_name().to_string_lossy().into_owned();
                if !ignoredDirName(&name) {
                    subdirs.push(entryPath);
                }
            }
            EntryTarget::File { isLink } => {
                if readableFileKind(&entryPath, isLink).is_some() {
                    return true;
                }
            }
            EntryTarget::Skip => {}
        }
    }
    for subdir in subdirs {
        if dirContainsReadable(&subdir, depth - 1, budget, visited) {
            return true;
        }
    }
    false
}

fn pathInfoImpl(path: &Path) -> Result<PathKind, StorageError> {
    match fs::metadata(path) {
        Ok(meta) => {
            let logical = normalizeLogicalPath(path).unwrap_or_else(|_| path.to_path_buf());
            let canonicalPath = fs::canonicalize(&logical)
                .ok()
                .map(|resolved| normalizeDisplayPath(&resolved));
            let isLink = fs::symlink_metadata(&logical)
                .map(|symMeta| symMeta.file_type().is_symlink())
                .unwrap_or(false);
            let kind = if meta.is_dir() {
                None
            } else {
                readableFileKind(&logical, isLink).map(str::to_owned)
            };
            Ok(PathKind {
                path: normalizeDisplayPath(&logical),
                canonicalPath,
                exists: true,
                isDir: meta.is_dir(),
                kind,
            })
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(PathKind {
            path: normalizeDisplayPath(path),
            canonicalPath: None,
            exists: false,
            isDir: false,
            kind: None,
        }),
        Err(error) => Err(StorageError::io(error)),
    }
}

#[cfg(test)]
fn listDirectoryImpl(path: &Path, showAll: bool) -> Result<DirectoryListing, StorageError> {
    listDirectoryKeeping(path, showAll, &[])
}

// `keep` lists folder paths that stay listed even when hidden or empty, such as a folder the user just created.
fn listDirectoryKeeping(
    path: &Path,
    showAll: bool,
    keep: &[String],
) -> Result<DirectoryListing, StorageError> {
    let keepKeys: HashSet<String> = keep
        .iter()
        .map(|item| normalizeDisplayPath(Path::new(item)).to_lowercase())
        .collect();
    let meta = fs::metadata(path).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            StorageError::missing("Folder no longer exists.")
        } else {
            StorageError::io(error)
        }
    })?;
    if !meta.is_dir() {
        return Err(StorageError::io("Selected path is not a folder."));
    }
    let logicalDir = normalizeLogicalPath(path)?;
    let rootCanonical = logicalDir.canonicalize().ok();
    let readDir = fs::read_dir(&logicalDir).map_err(StorageError::io)?;
    let mut entries = Vec::new();
    let mut truncated = false;
    for (inspected, item) in readDir.enumerate() {
        if inspected >= 2000 {
            truncated = true;
            break;
        }
        let Ok(entry) = item else {
            continue;
        };
        let entryPath = entry.path();
        let Ok(fileType) = entry.file_type() else {
            continue;
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        match classifyEntry(&entryPath, fileType) {
            EntryTarget::Dir => {
                let ignored = ignoredDirName(&name);
                let displayPath = normalizeDisplayPath(&entryPath);
                let kept = keepKeys.contains(&displayPath.to_lowercase());
                if ignored && !showAll && !kept {
                    continue;
                }
                let hasReadable = if ignored {
                    false
                } else {
                    let mut budget = 2000usize;
                    let mut visited = HashSet::new();
                    if let Some(ref canonicalRoot) = rootCanonical {
                        visited.insert(canonicalRoot.clone());
                    }
                    dirContainsReadable(&entryPath, 4, &mut budget, &mut visited)
                };
                if !showAll && !hasReadable && !kept {
                    continue;
                }
                entries.push(DirectoryEntry {
                    name,
                    path: displayPath,
                    isDir: true,
                    kind: None,
                    hasReadable,
                });
            }
            EntryTarget::File { isLink } => {
                let Some(kind) = readableFileKind(&entryPath, isLink) else {
                    continue;
                };
                entries.push(DirectoryEntry {
                    name,
                    path: normalizeDisplayPath(&entryPath),
                    isDir: false,
                    kind: Some(kind.into()),
                    hasReadable: true,
                });
            }
            EntryTarget::Skip => {}
        }
    }
    entries.sort_by(|left, right| {
        right
            .isDir
            .cmp(&left.isDir)
            .then_with(|| {
                left.name
                    .to_ascii_lowercase()
                    .cmp(&right.name.to_ascii_lowercase())
            })
            .then_with(|| left.name.cmp(&right.name))
    });
    Ok(DirectoryListing {
        root: normalizeDisplayPath(&logicalDir),
        parent: logicalDir.parent().map(normalizeDisplayPath),
        entries,
        truncated,
    })
}

fn searchDirectoryImpl(
    root: &Path,
    query: &str,
    maxResults: usize,
) -> Result<Vec<DirectoryEntry>, StorageError> {
    let meta = fs::metadata(root).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            StorageError::missing("Folder no longer exists.")
        } else {
            StorageError::io(error)
        }
    })?;
    if !meta.is_dir() {
        return Err(StorageError::io("Selected path is not a folder."));
    }
    let logicalRoot = normalizeLogicalPath(root)?;
    let trimmedQuery = query.trim().to_ascii_lowercase();
    if trimmedQuery.is_empty() {
        return Ok(Vec::new());
    }
    let limit = maxResults.min(500);
    let mut results = Vec::new();
    let mut budget = 6000usize;
    let mut visited = HashSet::new();
    if let Ok(canonicalRoot) = logicalRoot.canonicalize() {
        visited.insert(canonicalRoot);
    }
    let mut queue = VecDeque::from([(logicalRoot.clone(), 0usize)]);

    while let Some((dir, depth)) = queue.pop_front() {
        if budget == 0 || results.len() >= limit {
            break;
        }
        let Ok(readDir) = fs::read_dir(&dir) else {
            continue;
        };
        for item in readDir.flatten() {
            if budget == 0 || results.len() >= limit {
                break;
            }
            budget -= 1;
            let entryPath = item.path();
            let Ok(fileType) = item.file_type() else {
                continue;
            };
            let name = item.file_name().to_string_lossy().into_owned();
            match classifyEntry(&entryPath, fileType) {
                EntryTarget::Dir => {
                    if depth < 6 && !ignoredDirName(&name) {
                        let isUnvisited = entryPath
                            .canonicalize()
                            .map(|canonical| visited.insert(canonical))
                            .unwrap_or(true);
                        if isUnvisited {
                            queue.push_back((entryPath, depth + 1));
                        }
                    }
                }
                EntryTarget::File { isLink } => {
                    let Some(kind) = readableFileKind(&entryPath, isLink) else {
                        continue;
                    };
                    let relative = entryPath
                        .strip_prefix(&logicalRoot)
                        .map(|rel| {
                            rel.to_string_lossy()
                                .replace('\\', "/")
                                .to_ascii_lowercase()
                        })
                        .unwrap_or_else(|_| name.to_ascii_lowercase());
                    if name.to_ascii_lowercase().contains(&trimmedQuery)
                        || relative.contains(&trimmedQuery)
                    {
                        results.push(DirectoryEntry {
                            name,
                            path: normalizeDisplayPath(&entryPath),
                            isDir: false,
                            kind: Some(kind.into()),
                            hasReadable: true,
                        });
                    }
                }
                EntryTarget::Skip => {}
            }
        }
    }
    results.sort_by(|left, right| {
        left.path
            .to_ascii_lowercase()
            .cmp(&right.path.to_ascii_lowercase())
    });
    Ok(results)
}

fn createFileImpl(target: &Path, content: &str) -> Result<FileSnapshot, StorageError> {
    let fileName = target
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| StorageError::io("Invalid file path."))?;
    validateFileNamePart(fileName)?;
    let parent = target
        .parent()
        .ok_or_else(|| StorageError::io("Invalid parent folder."))?;
    if !parent.is_dir() {
        return Err(StorageError::missing("Parent folder does not exist."));
    }
    let mut handle = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(target)
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                StorageError::exists("A file with that name already exists.")
            } else {
                StorageError::io(error)
            }
        })?;
    handle
        .write_all(content.as_bytes())
        .map_err(StorageError::io)?;
    handle.sync_all().map_err(StorageError::io)?;
    readSnapshot(target)
}

fn createDirectoryImpl(target: &Path) -> Result<String, StorageError> {
    let folderName = target
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| StorageError::io("Invalid folder path."))?;
    validateFileNamePart(folderName)?;
    let parent = target
        .parent()
        .ok_or_else(|| StorageError::io("Invalid parent folder."))?;
    if !parent.is_dir() {
        return Err(StorageError::missing("Parent folder does not exist."));
    }
    let logical = normalizeLogicalPath(target)?;
    fs::create_dir(&logical).map_err(|error| {
        if error.kind() == std::io::ErrorKind::AlreadyExists {
            StorageError::exists("An item with that name already exists.")
        } else {
            StorageError::io(error)
        }
    })?;
    Ok(normalizeDisplayPath(&logical))
}

#[cfg(windows)]
fn moveWithoutOverwrite(source: &Path, destination: &Path) -> Result<(), StorageError> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(existing: *const u16, target: *const u16, flags: u32) -> i32;
    }
    let wide = |path: &Path| {
        path.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>()
    };
    let from = wide(source);
    let to = wide(destination);
    if from[..from.len() - 1].contains(&0) || to[..to.len() - 1].contains(&0) {
        return Err(StorageError::io("Invalid path."));
    }
    // Both buffers are NUL terminated and live for this call. Omitting
    // MOVEFILE_REPLACE_EXISTING also protects against concurrent file creation.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } != 0 {
        return Ok(());
    }
    let error = std::io::Error::last_os_error();
    if error.kind() == std::io::ErrorKind::AlreadyExists {
        return Err(StorageError::exists(
            "An item with that name already exists.",
        ));
    }
    Err(StorageError::io(error))
}

fn renamePathImpl(oldPath: &Path, newPath: &Path) -> Result<String, StorageError> {
    if fs::symlink_metadata(oldPath).is_err() {
        return Err(StorageError::missing(
            "The item to rename no longer exists.",
        ));
    }
    let newName = newPath
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| StorageError::io("Invalid target name."))?;
    validateFileNamePart(newName)?;
    let normalizedOld = normalizeLogicalPath(oldPath)?;
    let normalizedNew = normalizeLogicalPath(newPath)?;
    if fs::symlink_metadata(&normalizedNew).is_ok() {
        #[cfg(target_os = "windows")]
        let sameLogical = normalizeDisplayPath(&normalizedOld)
            .eq_ignore_ascii_case(&normalizeDisplayPath(&normalizedNew));
        #[cfg(not(target_os = "windows"))]
        let sameLogical = normalizedOld == normalizedNew;
        if !sameLogical {
            return Err(StorageError::exists(
                "An item with that name already exists.",
            ));
        }
    }
    if oldPath.is_dir() {
        if let (Ok(source), Some(parent)) = (oldPath.canonicalize(), newPath.parent()) {
            if parent
                .canonicalize()
                .is_ok_and(|target| target.starts_with(source))
            {
                return Err(StorageError::io("A folder cannot be moved inside itself."));
            }
        }
    }
    #[cfg(windows)]
    if normalizeDisplayPath(&normalizedOld)
        .eq_ignore_ascii_case(&normalizeDisplayPath(&normalizedNew))
    {
        fs::rename(&normalizedOld, &normalizedNew).map_err(StorageError::io)?;
    } else {
        moveWithoutOverwrite(&normalizedOld, &normalizedNew)?;
    }
    #[cfg(not(windows))]
    fs::rename(&normalizedOld, &normalizedNew).map_err(StorageError::io)?;
    Ok(normalizeDisplayPath(&normalizedNew))
}

#[tauri::command]
fn path_info(path: String) -> Result<PathKind, StorageError> {
    pathInfoImpl(Path::new(&path))
}

#[tauri::command]
fn list_directory(
    path: String,
    showAll: Option<bool>,
    keep: Option<Vec<String>>,
) -> Result<DirectoryListing, StorageError> {
    listDirectoryKeeping(
        Path::new(&path),
        showAll.unwrap_or(false),
        keep.as_deref().unwrap_or(&[]),
    )
}

#[tauri::command]
fn search_directory(
    root: String,
    query: String,
    maxResults: Option<usize>,
) -> Result<Vec<DirectoryEntry>, StorageError> {
    searchDirectoryImpl(Path::new(&root), &query, maxResults.unwrap_or(100))
}

fn indexWorkspaceFilesImpl(
    roots: &[PathBuf],
    maxDepth: usize,
    maxFiles: usize,
) -> Vec<IndexedFileEntry> {
    let depthLimit = maxDepth.min(12);
    let fileLimit = maxFiles.clamp(1, 10_000);
    let mut results = Vec::new();
    let mut visitedDirs = HashSet::new();
    let mut seenFiles = HashSet::new();
    let mut budget = 25_000usize;

    for root in roots {
        if budget == 0 || results.len() >= fileLimit {
            break;
        }
        let Ok(meta) = fs::metadata(root) else {
            continue;
        };
        if !meta.is_dir() {
            continue;
        }
        let Ok(logicalRoot) = normalizeLogicalPath(root) else {
            continue;
        };
        let canonicalOk = logicalRoot
            .canonicalize()
            .map(|canonical| visitedDirs.insert(canonical))
            .unwrap_or(true);
        if !canonicalOk {
            continue;
        }
        let mut queue = VecDeque::from([(logicalRoot.clone(), 0usize)]);
        while let Some((dir, depth)) = queue.pop_front() {
            if budget == 0 || results.len() >= fileLimit {
                break;
            }
            let Ok(readDir) = fs::read_dir(&dir) else {
                continue;
            };
            for item in readDir.flatten() {
                if budget == 0 || results.len() >= fileLimit {
                    break;
                }
                budget -= 1;
                let entryPath = item.path();
                let Ok(fileType) = item.file_type() else {
                    continue;
                };
                let name = item.file_name().to_string_lossy().into_owned();
                match classifyEntry(&entryPath, fileType) {
                    EntryTarget::Dir => {
                        if !ignoredDirName(&name) {
                            let displayPath = normalizeDisplayPath(&entryPath);
                            let dirKey = displayPath.to_ascii_lowercase();
                            if seenFiles.insert(dirKey) {
                                let relPath = entryPath
                                    .strip_prefix(&logicalRoot)
                                    .map(|rel| rel.to_string_lossy().replace('\\', "/"))
                                    .unwrap_or_else(|_| name.clone());
                                results.push(IndexedFileEntry {
                                    name: name.clone(),
                                    path: displayPath,
                                    relPath,
                                    kind: "folder".into(),
                                    isDir: true,
                                });
                            }
                            if depth < depthLimit {
                                let isUnvisited = entryPath
                                    .canonicalize()
                                    .map(|canonical| visitedDirs.insert(canonical))
                                    .unwrap_or(true);
                                if isUnvisited {
                                    queue.push_back((entryPath, depth + 1));
                                }
                            }
                        }
                    }
                    EntryTarget::File { isLink } => {
                        let Some(kind) = readableFileKind(&entryPath, isLink) else {
                            continue;
                        };
                        let displayPath = normalizeDisplayPath(&entryPath);
                        let fileKey = displayPath.to_ascii_lowercase();
                        if !seenFiles.insert(fileKey) {
                            continue;
                        }
                        let relPath = entryPath
                            .strip_prefix(&logicalRoot)
                            .map(|rel| rel.to_string_lossy().replace('\\', "/"))
                            .unwrap_or_else(|_| name.clone());
                        results.push(IndexedFileEntry {
                            name,
                            path: displayPath,
                            relPath,
                            kind: kind.into(),
                            isDir: false,
                        });
                    }
                    EntryTarget::Skip => {}
                }
            }
        }
    }
    results.sort_by(|left, right| {
        left.relPath
            .to_ascii_lowercase()
            .cmp(&right.relPath.to_ascii_lowercase())
            .then_with(|| left.path.cmp(&right.path))
    });
    results
}

#[tauri::command]
fn index_workspace_files(
    roots: Vec<String>,
    maxDepth: Option<usize>,
    maxFiles: Option<usize>,
) -> Vec<IndexedFileEntry> {
    let rootPaths: Vec<PathBuf> = roots.into_iter().map(PathBuf::from).collect();
    indexWorkspaceFilesImpl(&rootPaths, maxDepth.unwrap_or(5), maxFiles.unwrap_or(5000))
}

#[tauri::command]
fn create_file(
    state: tauri::State<AppState>,
    path: String,
    content: Option<String>,
) -> Result<FileSnapshot, StorageError> {
    let _writeGuard = state.writeLock.lock().map_err(StorageError::io)?;
    createFileImpl(Path::new(&path), content.as_deref().unwrap_or(""))
}

#[tauri::command]
fn create_directory(state: tauri::State<AppState>, path: String) -> Result<String, StorageError> {
    let _writeGuard = state.writeLock.lock().map_err(StorageError::io)?;
    createDirectoryImpl(Path::new(&path))
}

#[cfg(windows)]
fn moveToRecycleBin(path: &Path) -> Result<String, StorageError> {
    use std::os::windows::ffi::OsStrExt;
    #[cfg_attr(target_pointer_width = "32", repr(C, packed(1)))]
    #[cfg_attr(target_pointer_width = "64", repr(C))]
    struct SHFileOpStructW {
        hwnd: *mut c_void,
        wFunc: u32,
        pFrom: *const u16,
        pTo: *const u16,
        fFlags: u16,
        fAnyOperationsAborted: i32,
        hNameMappings: *mut c_void,
        lpszProgressTitle: *const u16,
    }
    #[link(name = "shell32")]
    extern "system" {
        fn SHFileOperationW(lpFileOp: *mut SHFileOpStructW) -> i32;
    }

    let (logical, clean, _meta) = validateDeletablePath(path)?;
    let mut wide: Vec<u16> = Path::new(&clean).as_os_str().encode_wide().collect();
    if wide.is_empty() || wide.contains(&0) {
        return Err(StorageError::io("Invalid path."));
    }
    wide.push(0);
    wide.push(0);
    let _ = logical;

    const FO_DELETE: u32 = 0x0003;
    const FOF_SILENT: u16 = 0x0004;
    const FOF_NOCONFIRMATION: u16 = 0x0010;
    const FOF_ALLOWUNDO: u16 = 0x0040;
    const FOF_NOERRORUI: u16 = 0x0400;

    let mut op = SHFileOpStructW {
        hwnd: std::ptr::null_mut(),
        wFunc: FO_DELETE,
        pFrom: wide.as_ptr(),
        pTo: std::ptr::null(),
        fFlags: FOF_SILENT | FOF_NOCONFIRMATION | FOF_ALLOWUNDO | FOF_NOERRORUI,
        fAnyOperationsAborted: 0,
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: std::ptr::null(),
    };
    let code = unsafe { SHFileOperationW(&mut op) };
    if code != 0 || op.fAnyOperationsAborted != 0 {
        return Err(StorageError::io(format!(
            "Could not move item to Recycle Bin (error {code})."
        )));
    }
    Ok(clean)
}

#[cfg(not(windows))]
fn moveToRecycleBin(path: &Path) -> Result<String, StorageError> {
    let (logical, clean, meta) = validateDeletablePath(path)?;
    if meta.is_dir() {
        fs::remove_dir_all(&logical).map_err(StorageError::io)?;
    } else {
        fs::remove_file(&logical).map_err(StorageError::io)?;
    }
    Ok(clean)
}

fn validateDeletablePath(path: &Path) -> Result<(PathBuf, String, fs::Metadata), StorageError> {
    let meta = fs::symlink_metadata(path).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            StorageError::missing("Item no longer exists.")
        } else {
            StorageError::io(error)
        }
    })?;
    let logical = normalizeLogicalPath(path)?;
    let clean = normalizeDisplayPath(&logical);
    let hasNormal = logical
        .components()
        .any(|component| matches!(component, Component::Normal(_)));
    if !hasNormal || logical.parent().is_none() {
        return Err(StorageError::io("Cannot delete a drive or share root."));
    }
    Ok((logical, clean, meta))
}

#[tauri::command]
fn rename_path(
    state: tauri::State<AppState>,
    oldPath: String,
    newPath: String,
) -> Result<String, StorageError> {
    let _writeGuard = state.writeLock.lock().map_err(StorageError::io)?;
    renamePathImpl(Path::new(&oldPath), Path::new(&newPath))
}

#[tauri::command]
fn delete_path(state: tauri::State<AppState>, path: String) -> Result<String, StorageError> {
    let _writeGuard = state.writeLock.lock().map_err(StorageError::io)?;
    moveToRecycleBin(Path::new(&path))
}

#[derive(Debug, Serialize)]
struct RemoteImagePayload {
    mime: String,
    dataBase64: String,
}

const MAX_REMOTE_IMAGE_BYTES: usize = 15 * 1024 * 1024;

fn isUnsafeRemoteIp(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.is_documentation()
        }
        std::net::IpAddr::V6(v6) => {
            let first = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (first & 0xfe00) == 0xfc00
                || (first & 0xffc0) == 0xfe80
                || v6
                    .to_ipv4_mapped()
                    .is_some_and(|v4| isUnsafeRemoteIp(std::net::IpAddr::V4(v4)))
        }
    }
}

fn validateRemoteImageUrl(raw: &str) -> Result<reqwest::Url, StorageError> {
    let parsed = reqwest::Url::parse(raw.trim())
        .map_err(|_| StorageError::io("Enter a complete HTTP(S) image URL."))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(StorageError::io("Only HTTP(S) image URLs are supported."));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(StorageError::io("Image URLs cannot include credentials."));
    }
    let Some(hostStr) = parsed.host_str() else {
        return Err(StorageError::io("Image URL must include a host."));
    };
    let cleanHost = hostStr.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = cleanHost.parse::<std::net::IpAddr>() {
        if isUnsafeRemoteIp(ip) {
            return Err(StorageError::io(
                "Private or loopback image hosts are blocked.",
            ));
        }
    } else {
        let lower = cleanHost.to_ascii_lowercase();
        if lower == "localhost" || lower.ends_with(".localhost") || lower.ends_with(".local") {
            return Err(StorageError::io("Local network image hosts are blocked."));
        }
    }
    Ok(parsed)
}

#[tauri::command]
async fn fetch_remote_image(url: String) -> Result<RemoteImagePayload, StorageError> {
    let parsed = validateRemoteImageUrl(&url)?;
    let redirectPolicy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 5 {
            return attempt.error("Too many redirects.");
        }
        if validateRemoteImageUrl(attempt.url().as_str()).is_err() {
            return attempt.error("Blocked unsafe redirect target.");
        }
        attempt.follow()
    });
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .redirect(redirectPolicy)
        .user_agent(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 MarkdownBBCode/0.2",
        )
        .build()
        .map_err(StorageError::io)?;
    let mut response = client
        .get(parsed)
        .send()
        .await
        .map_err(StorageError::io)?
        .error_for_status()
        .map_err(StorageError::io)?;
    validateRemoteImageUrl(response.url().as_str())?;
    let contentType = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if !contentType.starts_with("image/") {
        return Err(StorageError::io(
            "Remote resource did not return an image content type.",
        ));
    }
    if response
        .content_length()
        .is_some_and(|len| len > MAX_REMOTE_IMAGE_BYTES as u64)
    {
        return Err(StorageError::io(
            "Remote image exceeds the 15 MB size limit.",
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(StorageError::io)? {
        if bytes.len() + chunk.len() > MAX_REMOTE_IMAGE_BYTES {
            return Err(StorageError::io(
                "Remote image exceeds the 15 MB size limit.",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(RemoteImagePayload {
        mime: contentType,
        dataBase64: base64::engine::general_purpose::STANDARD.encode(&bytes),
    })
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), StorageError> {
    let candidate = Path::new(&path);
    let meta = fs::metadata(candidate).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            StorageError::missing("Item no longer exists.")
        } else {
            StorageError::io(error)
        }
    })?;
    let logical = normalizeLogicalPath(candidate)?;
    let clean = normalizeDisplayPath(&logical);
    #[cfg(target_os = "windows")]
    {
        if meta.is_dir() {
            std::process::Command::new("explorer.exe")
                .arg(&clean)
                .spawn()
                .map_err(StorageError::io)?;
        } else {
            std::process::Command::new("explorer.exe")
                .arg(format!("/select,{clean}"))
                .spawn()
                .map_err(StorageError::io)?;
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (&clean, meta.is_dir());
    Ok(())
}

// ==> Section 2C - Runtime Mode, Data Location, And Shared Updater <==
fn installStatusKey(status: fuzen_launch::InstallStatus) -> &'static str {
    match status {
        fuzen_launch::InstallStatus::Installed => "installed",
        fuzen_launch::InstallStatus::Portable => "portable",
        fuzen_launch::InstallStatus::OrphanedInstall => "orphanedInstall",
        fuzen_launch::InstallStatus::Other => "other",
    }
}

fn dataLocationKey(location: fuzen_launch::DataLocationKind) -> &'static str {
    match location {
        fuzen_launch::DataLocationKind::Local => "local",
        fuzen_launch::DataLocationKind::AppData => "appdata",
    }
}

fn moveDataOptions() -> fuzen_launch::DataMoveOptions {
    fuzen_launch::DataMoveOptions {
        webview_folders: vec!["webview".into(), "EBWebView".into()],
        excluded_top_level_dirs: vec!["webview".into(), "EBWebView".into()],
        ..fuzen_launch::DataMoveOptions::default()
    }
}

fn realRoamingAppDataDir(executableDir: &Path) -> PathBuf {
    fuzen_launch::roaming_app_data_dir()
        .map(|dir| dir.join(APP_IDENTIFIER))
        .unwrap_or_else(|_| executableDir.join(fuzen_launch::DATA_FOLDER_NAME))
}

fn readStartupPreferences(
    dataDirectory: &Path,
) -> (tauri_plugin_fuzen_updater::UpdateMode, Vec<String>) {
    let parsed = fs::read(dataDirectory.join("session.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok());
    let preferences = parsed.as_ref().and_then(|value| value.get("preferences"));
    let associations = preferences
        .and_then(|prefs| prefs.get("fileAssociations"))
        .and_then(|ids| ids.as_array())
        .into_iter()
        .flatten()
        .filter_map(|id| id.as_str().map(str::to_owned))
        .collect();
    let mode = match preferences
        .and_then(|prefs| prefs.get("updateMode"))
        .and_then(|mode| mode.as_str())
    {
        Some("manual") => tauri_plugin_fuzen_updater::UpdateMode::Manual,
        Some("notify") => tauri_plugin_fuzen_updater::UpdateMode::Notify,
        Some("download") => tauri_plugin_fuzen_updater::UpdateMode::Download,
        Some("auto") => tauri_plugin_fuzen_updater::UpdateMode::Auto,
        _ => tauri_plugin_fuzen_updater::UpdateMode::Notify,
    };
    (mode, associations)
}

// The theme preference lives in its own tiny file so Rust can read it before building the window
// (no flash of the OS theme) without parsing session.json, which holds every open document.
const APPEARANCE_FILE: &str = "appearance.json";

fn normalizeThemePreference(value: Option<&str>) -> &'static str {
    match value {
        Some("light") => "light",
        Some("dark") => "dark",
        _ => "auto",
    }
}

fn readThemePreference(dataDirectory: &Path) -> &'static str {
    let parsed = fs::read(dataDirectory.join(APPEARANCE_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok());
    normalizeThemePreference(
        parsed
            .as_ref()
            .and_then(|value| value.get("theme"))
            .and_then(|value| value.as_str()),
    )
}

fn windowTheme(preference: &str) -> Option<tauri::Theme> {
    match preference {
        "light" => Some(tauri::Theme::Light),
        "dark" => Some(tauri::Theme::Dark),
        _ => None,
    }
}

#[tauri::command]
fn get_theme_preference(state: tauri::State<AppState>) -> String {
    readThemePreference(&state.dataDirectory).to_owned()
}

#[tauri::command]
fn set_theme_preference(
    window: tauri::WebviewWindow,
    state: tauri::State<AppState>,
    theme: String,
) -> Result<String, StorageError> {
    let preference = normalizeThemePreference(Some(&theme));
    let bytes = serde_json::to_vec(&serde_json::json!({ "theme": preference }))
        .map_err(StorageError::io)?;
    {
        let _writeGuard = state.writeLock.lock().map_err(StorageError::io)?;
        atomicWrite(&state.dataDirectory.join(APPEARANCE_FILE), &bytes)?;
    }
    window
        .set_theme(windowTheme(preference))
        .map_err(StorageError::io)?;
    Ok(preference.to_owned())
}

// Style presets live in their own file, read only when a preset menu or Settings page first needs
// them, so startup never touches it. The page normalizes the contents.
const STYLE_PRESETS_FILE: &str = "style-presets.json";

fn readStylePresets(dataDirectory: &Path) -> serde_json::Value {
    fs::read(dataDirectory.join(STYLE_PRESETS_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
        .filter(|value| value.is_object())
        .unwrap_or_else(|| serde_json::json!({ "version": 1, "presets": [] }))
}

#[cfg(windows)]
fn installed_font_families() -> Vec<String> {
    use std::{collections::BTreeSet, ffi::c_void, ptr::null_mut};

    // LOGFONTW is the first member of the enumeration callback's ENUMLOGFONTW.
    #[repr(C)]
    struct LogFont {
        metrics: [i32; 5],
        attributes: [u8; 8],
        face_name: [u16; 32],
    }
    type FontCallback = unsafe extern "system" fn(*const LogFont, *const c_void, u32, isize) -> i32;

    #[link(name = "user32")]
    extern "system" {
        fn GetDC(window: *mut c_void) -> *mut c_void;
        fn ReleaseDC(window: *mut c_void, context: *mut c_void) -> i32;
    }
    #[link(name = "gdi32")]
    extern "system" {
        fn EnumFontFamiliesW(
            context: *mut c_void,
            family: *const u16,
            callback: FontCallback,
            data: isize,
        ) -> i32;
    }

    unsafe extern "system" fn collect_family(
        font: *const LogFont,
        _: *const c_void,
        _: u32,
        data: isize,
    ) -> i32 {
        // GDI calls synchronously with the same set passed below.
        let families = unsafe { &mut *(data as *mut BTreeSet<String>) };
        let face = unsafe { &(*font).face_name };
        let end = face
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(face.len());
        let name = String::from_utf16_lossy(&face[..end]);
        if !name.is_empty() && !name.starts_with('@') {
            families.insert(name);
        }
        1
    }

    let mut families = BTreeSet::<String>::new();
    // A null family enumerates one face per family on the screen device.
    unsafe {
        let context = GetDC(null_mut());
        if !context.is_null() {
            EnumFontFamiliesW(
                context,
                std::ptr::null(),
                collect_family,
                std::ptr::addr_of_mut!(families) as isize,
            );
            ReleaseDC(null_mut(), context);
        }
    }
    families.into_iter().collect()
}

#[tauri::command]
fn list_editor_fonts() -> Vec<String> {
    #[cfg(windows)]
    return installed_font_families();
    #[cfg(not(windows))]
    Vec::new()
}

#[tauri::command]
fn load_style_presets(state: tauri::State<AppState>) -> serde_json::Value {
    readStylePresets(&state.dataDirectory)
}

#[tauri::command]
fn save_style_presets(
    state: tauri::State<AppState>,
    presets: serde_json::Value,
) -> Result<(), StorageError> {
    if !presets.is_object() {
        return Err(StorageError::io("Style presets must be a JSON object."));
    }
    let bytes = serde_json::to_vec_pretty(&presets).map_err(StorageError::io)?;
    let _writeGuard = state.writeLock.lock().map_err(StorageError::io)?;
    atomicWrite(&state.dataDirectory.join(STYLE_PRESETS_FILE), &bytes)
}

#[tauri::command]
fn app_runtime_info(state: tauri::State<AppState>) -> RuntimeInfo {
    let (installStatus, isPortable, canUseLocalData, readOnlyReason) = if IS_DEV_BUILD {
        (
            state.installStatus,
            state.isPortable,
            state.canUseLocalData,
            None,
        )
    } else if let Some(appRoot) = state.executablePath.parent() {
        let resolved = fuzen_launch::resolve_data_location(appRoot, &state.otherDataDirectory, &[]);
        let writable = resolved.can_use_local_data;
        let reason = (!writable)
            .then(|| fuzen_launch::probe_writable(appRoot).err())
            .flatten();
        (
            resolved.install_status,
            resolved.install_status == fuzen_launch::InstallStatus::Portable,
            writable,
            reason,
        )
    } else {
        (
            state.installStatus,
            state.isPortable,
            state.canUseLocalData,
            None,
        )
    };
    RuntimeInfo {
        version: env!("CARGO_PKG_VERSION").to_owned(),
        isDev: IS_DEV_BUILD,
        isPortable,
        executablePath: normalizeDisplayPath(&state.executablePath),
        installStatus: installStatusKey(installStatus).to_owned(),
        dataLocation: dataLocationKey(state.dataLocation).to_owned(),
        dataFolder: normalizeDisplayPath(&state.dataDirectory),
        otherDataFolder: normalizeDisplayPath(&state.otherDataDirectory),
        canUseLocalData,
        readOnlyReason,
    }
}

#[tauri::command]
fn set_updater_busy(state: tauri::State<AppState>, busy: bool) {
    state.updaterBusy.store(busy, Ordering::Relaxed);
}

#[tauri::command]
fn open_data_folder(state: tauri::State<AppState>) -> Result<(), StorageError> {
    fs::create_dir_all(&state.dataDirectory).map_err(StorageError::io)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&state.dataDirectory)
            .spawn()
            .map_err(StorageError::io)?;
    }
    Ok(())
}

#[tauri::command]
fn move_data_location(
    app: tauri::AppHandle,
    state: tauri::State<AppState>,
    toLocal: bool,
) -> Result<(), StorageError> {
    if IS_DEV_BUILD {
        return Err(StorageError::io(
            "Every copy of Markdown BBCode Dev shares one data folder, so it can't be moved.",
        ));
    }
    if state.updaterBusy.load(Ordering::Relaxed) {
        return Err(StorageError::io(
            "Resolve open conflicts or save errors before moving your data folder.",
        ));
    }
    let currentlyLocal = state.dataLocation == fuzen_launch::DataLocationKind::Local;
    if toLocal == currentlyLocal {
        return Ok(());
    }
    if toLocal {
        let appRoot = state
            .executablePath
            .parent()
            .ok_or_else(|| StorageError::io("Cannot locate application folder."))?;
        if let Err(detail) = fuzen_launch::probe_writable(appRoot) {
            return Err(StorageError::io(format!(
                "Application folder is not writable: {detail}"
            )));
        }
    }
    let _ = app.save_window_state(windowStateFlags());
    fuzen_launch::restart_to_move(toLocal, &[]).map_err(StorageError::io)?;
    app.exit(0);
    Ok(())
}

fn markdownBbcodeAssociationsSpec() -> fuzen_launch::AppAssociationsSpec {
    let mut spec = fuzen_launch::AppAssociationsSpec::new(
        "Markdown BBCode",
        "Markdown editor with optional Nexus and Steam BBCode export",
    );
    spec.exe_name = Some("Markdown BBCode.exe".into());
    spec.prog_ids = vec![
        fuzen_launch::ProgIdSpec::new("MarkdownBBCode.Markdown", "Markdown Document"),
        fuzen_launch::ProgIdSpec::new("MarkdownBBCode.MarkdownBBCode", "Markdown BBCode Document"),
        fuzen_launch::ProgIdSpec::new("MarkdownBBCode.BBCode", "BBCode Document"),
        fuzen_launch::ProgIdSpec::new("MarkdownBBCode.Text", "Plain Text Document"),
    ];
    spec.entries = vec![
        fuzen_launch::AssociationEntrySpec::file_ext(".md", "MarkdownBBCode.Markdown")
            .with_default_selected(true),
        fuzen_launch::AssociationEntrySpec::file_ext(".markdown", "MarkdownBBCode.Markdown")
            .with_default_selected(true),
        fuzen_launch::AssociationEntrySpec::file_ext(".mdbbcode", "MarkdownBBCode.MarkdownBBCode")
            .with_default_selected(true),
        fuzen_launch::AssociationEntrySpec::file_ext(".bbcode", "MarkdownBBCode.BBCode")
            .with_default_selected(false),
        fuzen_launch::AssociationEntrySpec::file_ext(".txt", "MarkdownBBCode.Text")
            .with_default_selected(false),
    ];
    spec
}

#[tauri::command]
fn get_file_associations_status(
    state: tauri::State<AppState>,
    selectedIds: Option<Vec<String>>,
) -> fuzen_launch::FileAssociationsStatus {
    let spec = markdownBbcodeAssociationsSpec();
    let explicit = selectedIds.as_deref().unwrap_or(&[]);
    fuzen_launch::file_associations_status(
        &fuzen_launch::WindowsRegistry,
        &spec,
        &state.executablePath,
        Some(explicit),
        Some(false),
        state.isPortable,
    )
}

#[tauri::command]
fn apply_file_associations(
    state: tauri::State<AppState>,
    selectedIds: Vec<String>,
) -> Result<fuzen_launch::FileAssociationsStatus, StorageError> {
    if IS_DEV_BUILD {
        return Err(StorageError::io(
            "Markdown BBCode Dev never changes Windows' file types.",
        ));
    }
    let spec = markdownBbcodeAssociationsSpec();
    fuzen_launch::apply_file_associations(
        &fuzen_launch::WindowsRegistry,
        &spec,
        &state.executablePath,
        &selectedIds,
    )
    .map_err(StorageError::io)?;
    Ok(fuzen_launch::file_associations_status(
        &fuzen_launch::WindowsRegistry,
        &spec,
        &state.executablePath,
        Some(&selectedIds),
        Some(false),
        state.isPortable,
    ))
}

#[tauri::command]
fn open_default_apps() -> Result<(), StorageError> {
    fuzen_launch::open_default_apps_settings(&markdownBbcodeAssociationsSpec().app_name)
        .map_err(StorageError::io)
}

// ==> Section 3 - Portable Window Lifecycle <==
const GRACEFUL_CLOSE_FLAG: &str = "--graceful-close";
const MAX_DIAGNOSTIC_LOG_BYTES: usize = 16 * 1024;
const DIAGNOSTIC_LOG_FILE: &str = "launch-diagnostics.log";

fn deelevateOptions() -> fuzen_launch::DeelevateOptions {
    fuzen_launch::DeelevateOptions::new()
        .with_opt_out_flag(GRACEFUL_CLOSE_FLAG)
        .with_opt_out_flag(fuzen_launch::REMOVE_HANDLERS_ARG)
        .with_opt_out_env("MBB_NO_DEELEVATE")
}

fn isKnownAppFlag(argument: &str) -> bool {
    matches!(argument, GRACEFUL_CLOSE_FLAG)
        || argument == fuzen_launch::REMOVE_HANDLERS_ARG
        || argument == fuzen_launch::NO_DEELEVATE_FLAG
        || argument.starts_with(tauri_plugin_fuzen_updater::WAIT_PID_ARG_PREFIX)
        || argument.starts_with(tauri_plugin_fuzen_updater::UPDATED_ARG_PREFIX)
}

fn argumentPaths(arguments: impl Iterator<Item = String>, workingDirectory: &Path) -> Vec<String> {
    let mut paths = Vec::new();
    let mut iter = arguments;
    while let Some(argument) = iter.next() {
        if argument == fuzen_launch::MOVE_DATA_FLAG {
            let _ = iter.next();
            let _ = iter.next();
            continue;
        }
        if argument.trim().is_empty() || isKnownAppFlag(&argument) {
            continue;
        }
        paths.push(
            workingDirectory
                .join(argument)
                .to_string_lossy()
                .into_owned(),
        );
    }
    paths
}

fn hasGracefulCloseFlag<I, S>(arguments: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    arguments
        .into_iter()
        .any(|arg| arg.as_ref() == GRACEFUL_CLOSE_FLAG)
}

fn appendDiagnosticLog(dataDirectory: &Path, message: &str) {
    let cleanMessage = message.replace(['\r', '\n'], " ");
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let line = format!("[{timestamp} pid={}] {cleanMessage}\n", std::process::id());
    let logPath = dataDirectory.join(DIAGNOSTIC_LOG_FILE);
    let mut combined = fs::read_to_string(&logPath).unwrap_or_default();
    combined.push_str(&line);
    if combined.len() > MAX_DIAGNOSTIC_LOG_BYTES {
        let targetKeep = MAX_DIAGNOSTIC_LOG_BYTES / 2;
        let mut trimStart = combined.len().saturating_sub(targetKeep);
        while !combined.is_char_boundary(trimStart) && trimStart < combined.len() {
            trimStart += 1;
        }
        if let Some(newlineOffset) = combined[trimStart..].find('\n') {
            trimStart += newlineOffset + 1;
        }
        if trimStart < combined.len() {
            combined = combined[trimStart..].to_owned();
        } else {
            combined = line;
            if combined.len() > MAX_DIAGNOSTIC_LOG_BYTES {
                let mut start = combined.len() - MAX_DIAGNOSTIC_LOG_BYTES;
                while !combined.is_char_boundary(start) {
                    start += 1;
                }
                combined = combined[start..].to_owned();
            }
        }
    }
    let _ = fs::write(&logPath, combined);
}

#[cfg(test)]
fn hasNoDeelevateFlag<I, S>(arguments: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    arguments
        .into_iter()
        .any(|arg| arg.as_ref() == fuzen_launch::NO_DEELEVATE_FLAG)
}

#[cfg(test)]
fn shouldAttemptDeelevate<I, S>(arguments: I, noDeelevateEnv: bool, cdpEnv: bool) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let collected: Vec<String> = arguments
        .into_iter()
        .map(|arg| arg.as_ref().to_owned())
        .collect();
    fuzen_launch::should_attempt_deelevate(&collected, &deelevateOptions(), |name| match name {
        "MBB_NO_DEELEVATE" if noDeelevateEnv => Some("1".into()),
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS" if cdpEnv => {
            Some("--remote-debugging-port=1".into())
        }
        _ => None,
    })
}

#[cfg(test)]
fn quoteWindowsArg(argument: &str) -> String {
    fuzen_launch::quote_windows_arg(argument)
}

#[cfg(test)]
fn buildDeelevateCommandLine(executablePath: &Path, rawArgs: &[String]) -> String {
    fuzen_launch::build_deelevate_command_line(
        executablePath,
        rawArgs,
        fuzen_launch::NO_DEELEVATE_FLAG,
    )
}

struct ContextMenuEntry {
    name: String,
    isSeparator: bool,
}

fn shouldKeepContextMenuEntry(name: &str, isEditable: bool, hasSelection: bool) -> bool {
    if isEditable {
        matches!(
            name.to_ascii_lowercase().as_str(),
            "cut"
                | "copy"
                | "paste"
                | "pasteandmatchstyle"
                | "pasteasplaintext"
                | "selectall"
                | "undo"
                | "redo"
                | "spellcheck"
                | "spelling"
                | "checkspelling"
                | "addtodictionary"
                | "ignoreall"
                | "nospellingsuggestions"
        )
    } else if hasSelection {
        name.eq_ignore_ascii_case("copy")
    } else {
        false
    }
}

fn planContextMenuRemovals(
    entries: &[ContextMenuEntry],
    isEditable: bool,
    hasSelection: bool,
) -> (Vec<usize>, bool) {
    if !isEditable && !hasSelection {
        return ((0..entries.len()).collect(), true);
    }

    let mut keep = vec![false; entries.len()];
    let mut lastKeptSeparator: Option<usize> = None;
    let mut hasActionItem = false;

    for (index, entry) in entries.iter().enumerate() {
        if entry.isSeparator {
            if hasActionItem && lastKeptSeparator.is_none() {
                keep[index] = true;
                lastKeptSeparator = Some(index);
            }
        } else if shouldKeepContextMenuEntry(&entry.name, isEditable, hasSelection) {
            keep[index] = true;
            lastKeptSeparator = None;
            hasActionItem = true;
        }
    }

    if let Some(trailingSeparator) = lastKeptSeparator {
        keep[trailingSeparator] = false;
    }

    if !hasActionItem {
        return ((0..entries.len()).collect(), true);
    }

    let removals = keep
        .into_iter()
        .enumerate()
        .filter_map(|(index, kept)| (!kept).then_some(index))
        .collect();
    (removals, false)
}

#[cfg(target_os = "windows")]
fn createCopyAsMenu(
    environment: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Environment,
    app: tauri::AppHandle,
) -> windows_core::Result<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2ContextMenuItem>
{
    use webview2_com::{
        CustomItemSelectedEventHandler,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2Environment9, COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND,
            COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SUBMENU,
        },
    };
    use windows_core::{w, Interface};
    let environment = environment.cast::<ICoreWebView2Environment9>()?;
    unsafe {
        let menu = environment.CreateContextMenuItem(
            w!("Copy As"),
            None,
            COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SUBMENU,
        )?;
        let children = menu.Children()?;
        for (index, (label, format)) in [
            (w!("Markdown"), "markdown"),
            (w!("Nexus BBCode"), "nexus"),
            (w!("Steam BBCode"), "steam"),
            (w!("Rich Text"), "rich"),
            (w!("Unformatted"), "plain"),
        ]
        .into_iter()
        .enumerate()
        {
            let item = environment.CreateContextMenuItem(
                label,
                None,
                COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND,
            )?;
            let app = app.clone();
            let handler = CustomItemSelectedEventHandler::create(Box::new(move |_, _| {
                let _ = app.emit("visual-copy-as", format);
                Ok(())
            }));
            let mut token = 0;
            item.add_CustomItemSelected(&handler, &mut token)?;
            children.InsertValueAtIndex(index as u32, &item)?;
        }
        Ok(menu)
    }
}

#[cfg(target_os = "windows")]
fn configureContextMenuFilter(window: &tauri::WebviewWindow) {
    use webview2_com::{
        take_pwstr, ContextMenuRequestedEventHandler, ExecuteScriptCompletedHandler,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_11, COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND,
            COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR, COREWEBVIEW2_PERMISSION_KIND,
            COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
        },
        PermissionRequestedEventHandler,
    };
    use windows_core::{Interface, BOOL, PWSTR};

    let app = window.app_handle().clone();
    let _ = window.with_webview(move |webview| unsafe {
        let copyAs = createCopyAsMenu(&webview.environment(), app).ok();
        let Ok(coreWebView) = webview.controller().CoreWebView2() else {
            return;
        };
        let permHandler = PermissionRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            if args.PermissionKind(&mut kind).is_ok()
                && kind == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ
            {
                let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
            }
            Ok(())
        }));
        let mut permToken = 0i64;
        let _ = coreWebView.add_PermissionRequested(&permHandler, &mut permToken);
        let Ok(coreWebView11) = coreWebView.cast::<ICoreWebView2_11>() else {
            return;
        };
        let handler = ContextMenuRequestedEventHandler::create(Box::new(move |sender, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let Ok(target) = args.ContextMenuTarget() else {
                return Ok(());
            };
            let mut isEditable = BOOL::default();
            let mut hasSelection = BOOL::default();
            let _ = target.IsEditable(&mut isEditable);
            let _ = target.HasSelection(&mut hasSelection);
            let editable = isEditable.as_bool();
            let selected = hasSelection.as_bool();
            if !editable && !selected {
                let _ = args.SetHandled(true);
                return Ok(());
            }

            let Ok(items) = args.MenuItems() else {
                return Ok(());
            };
            let mut count = 0u32;
            if items.Count(&mut count).is_err() {
                return Ok(());
            }
            let mut entries = Vec::with_capacity(count as usize);
            for index in 0..count {
                let Ok(item) = items.GetValueAtIndex(index) else {
                    entries.push(ContextMenuEntry {
                        name: String::new(),
                        isSeparator: false,
                    });
                    continue;
                };
                let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND::default();
                let _ = item.Kind(&mut kind);
                let mut rawName = PWSTR::null();
                let name = if item.Name(&mut rawName).is_ok() {
                    take_pwstr(rawName)
                } else {
                    String::new()
                };
                entries.push(ContextMenuEntry {
                    name,
                    isSeparator: kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR,
                });
            }

            let (removals, suppressMenu) = planContextMenuRemovals(&entries, editable, selected);
            if suppressMenu {
                let _ = args.SetHandled(true);
                return Ok(());
            }
            let insertAt = entries
                .iter()
                .enumerate()
                .filter(|(index, _)| removals.binary_search(index).is_err())
                .position(|(_, entry)| entry.name.eq_ignore_ascii_case("copy"))
                .map_or(0, |index| index as u32 + 1);
            for index in removals.into_iter().rev() {
                let _ = items.RemoveValueAtIndex(index as u32);
            }
            // Block selections may have no native selection. Ask the editor about this
            // context click before extending WebView2's own spelling and editing menu.
            if let (Some(menu), Some(view)) = (copyAs.clone(), sender) {
                let deferral = args.GetDeferral()?;
                let pending = deferral.clone();
                let callback =
                    ExecuteScriptCompletedHandler::create(Box::new(move |status, result| {
                        if status.is_ok() && result == "true" {
                            let _ = items.InsertValueAtIndex(insertAt, &menu);
                        }
                        pending.Complete()
                    }));
                if view
                    .ExecuteScript(
                        windows_core::w!(
                            "document.documentElement.hasAttribute('data-visual-copy')"
                        ),
                        &callback,
                    )
                    .is_err()
                {
                    deferral.Complete()?;
                }
            }
            Ok(())
        }));
        let mut token = 0i64;
        let _ = coreWebView11.add_ContextMenuRequested(&handler, &mut token);
    });
}

#[cfg(not(target_os = "windows"))]
fn configureContextMenuFilter(_window: &tauri::WebviewWindow) {}

fn main() {
    let executablePath = std::env::current_exe().expect("Cannot locate Markdown BBCode");
    let executableDir = executablePath
        .parent()
        .expect("Executable has no directory")
        .to_path_buf();
    let workingDirectory = std::env::current_dir().unwrap_or_default();
    let rawArgs: Vec<String> = std::env::args().skip(1).collect();
    if rawArgs
        .iter()
        .any(|arg| arg == fuzen_launch::REMOVE_HANDLERS_ARG)
    {
        if !IS_DEV_BUILD {
            let _ = fuzen_launch::unregister_file_associations(
                &fuzen_launch::WindowsRegistry,
                &markdownBbcodeAssociationsSpec(),
                &executablePath,
            );
        }
        std::process::exit(0);
    }
    let mut startupNotes: Vec<String> = Vec::new();
    match fuzen_launch::try_deelevate_current_process(&deelevateOptions()) {
        fuzen_launch::DeelevateOutcome::Relaunched => std::process::exit(0),
        fuzen_launch::DeelevateOutcome::Fallback(reason) => startupNotes.push(reason),
        fuzen_launch::DeelevateOutcome::NotElevated => {}
    }
    let gracefulCloseRequested = hasGracefulCloseFlag(rawArgs.iter());
    if !gracefulCloseRequested {
        let _startupArgs = tauri_plugin_fuzen_updater::handle_startup_args();
    }
    let realAppDataDir = realRoamingAppDataDir(&executableDir);
    let (
        dataDirectory,
        otherDataDirectory,
        dataLocation,
        installStatus,
        canUseLocalData,
        isPortable,
    ) = if IS_DEV_BUILD {
        // Every copy of Dev shares this folder, whether it runs live or as a portable.
        (
            realAppDataDir.clone(),
            realAppDataDir,
            fuzen_launch::DataLocationKind::AppData,
            fuzen_launch::InstallStatus::Portable,
            false,
            true,
        )
    } else {
        if !gracefulCloseRequested {
            let moveOptions = moveDataOptions();
            if let Err(error) = fuzen_launch::migrate_legacy_portable_markers(&executableDir) {
                startupNotes.push(format!("legacy marker migration failed: {error}"));
            }
            if let Err(error) = fuzen_launch::migrate_legacy_data_folder(
                &executableDir,
                LEGACY_DATA_FOLDERS,
                &moveOptions,
            ) {
                startupNotes.push(format!("legacy data migration failed: {error}"));
            }
            if let Some(moveRequest) = fuzen_launch::DataMoveRequest::parse_args(&rawArgs) {
                if let Err(error) = fuzen_launch::move_data_for_restart(
                    &executableDir,
                    &realAppDataDir,
                    moveRequest,
                    &moveOptions,
                ) {
                    startupNotes.push(format!("data move failed: {error}"));
                }
            }
            let companionPaths: Vec<String> = COMPANION_PATHS
                .iter()
                .map(|path| (*path).to_owned())
                .collect();
            if let Some(exeName) = executablePath.file_name().and_then(|name| name.to_str()) {
                tauri_plugin_fuzen_updater::cleanup_stale_files(
                    &executableDir,
                    exeName,
                    &companionPaths,
                );
            }
        }
        let resolved = fuzen_launch::resolve_data_location(&executableDir, &realAppDataDir, &[]);
        if !gracefulCloseRequested {
            let updatesDir = resolved.data_dir.join("updates");
            let copyKind = tauri_plugin_fuzen_updater::detect_copy_kind(&executableDir, &[]);
            let swapConfig = tauri_plugin_fuzen_updater::PortableSwapConfig {
                companion_paths: COMPANION_PATHS
                    .iter()
                    .map(|path| (*path).to_owned())
                    .collect(),
                ..Default::default()
            };
            if tauri_plugin_fuzen_updater::apply_staged_on_startup(
                &updatesDir,
                &executablePath,
                env!("CARGO_PKG_VERSION"),
                copyKind,
                &swapConfig,
            ) {
                std::process::exit(0);
            }
        }
        let portable = resolved.install_status == fuzen_launch::InstallStatus::Portable;
        (
            resolved.data_dir,
            resolved.other_data_dir,
            resolved.data_location,
            resolved.install_status,
            resolved.can_use_local_data,
            portable,
        )
    };
    if !gracefulCloseRequested {
        fs::create_dir_all(&dataDirectory)
            .expect("Application data folder must be writable. Move the app to a writable folder.");
        for note in &startupNotes {
            appendDiagnosticLog(&dataDirectory, note);
        }
    }
    let (initialUpdateMode, associationIds) = if gracefulCloseRequested {
        (tauri_plugin_fuzen_updater::UpdateMode::Notify, Vec::new())
    } else {
        readStartupPreferences(&dataDirectory)
    };
    let updaterBusy = Arc::new(AtomicBool::new(false));
    let busyCheck = Arc::clone(&updaterBusy);
    let windowStateAppHandle: Arc<Mutex<Option<tauri::AppHandle>>> = Arc::new(Mutex::new(None));
    let exitAppSlot = Arc::clone(&windowStateAppHandle);
    let pendingPaths = argumentPaths(rawArgs.into_iter(), &workingDirectory);
    let setupDataDirectory = dataDirectory.clone();
    let setupOtherDataDirectory = otherDataDirectory.clone();
    let setupExecutablePath = executablePath.clone();
    let setupUpdaterBusy = Arc::clone(&updaterBusy);
    let setupWindowStateHandle = Arc::clone(&windowStateAppHandle);
    let updaterPlugin = tauri_plugin_fuzen_updater::Builder::new()
        .dev_build(IS_DEV_BUILD)
        .companion_paths(COMPANION_PATHS.iter().copied())
        .updates_dir(dataDirectory.join("updates"))
        .initial_mode(initialUpdateMode)
        .is_busy(move || busyCheck.load(Ordering::Relaxed))
        .on_before_exit(move || {
            if let Ok(slot) = exitAppSlot.lock() {
                if let Some(handle) = slot.as_ref() {
                    let _ = handle.save_window_state(windowStateFlags());
                }
            }
        });
    let builder = tauri::Builder::default()
        .manage(PendingState {
            pendingPaths: Mutex::new(pendingPaths),
        })
        .plugin(tauri_plugin_single_instance::init(
            |app, arguments, workingDirectory| {
                if hasGracefulCloseFlag(arguments.iter().skip(1)) {
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.emit("request-close", ());
                    }
                    return;
                }
                let resolved =
                    argumentPaths(arguments.into_iter().skip(1), Path::new(&workingDirectory));
                let state = app.state::<PendingState>();
                if let Ok(mut pendingPaths) = state.pendingPaths.lock() {
                    pendingPaths.extend(resolved.iter().cloned());
                } else if let Some(appState) = app.try_state::<AppState>() {
                    appendDiagnosticLog(
                        &appState.dataDirectory,
                        "single-instance handoff: failed to lock pendingPaths",
                    );
                }
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                } else if let Some(appState) = app.try_state::<AppState>() {
                    appendDiagnosticLog(
                        &appState.dataDirectory,
                        "single-instance handoff: main window unavailable",
                    );
                }
                if !resolved.is_empty() {
                    if let Err(error) = app.emit("open-files", ()) {
                        if let Some(appState) = app.try_state::<AppState>() {
                            appendDiagnosticLog(
                                &appState.dataDirectory,
                                &format!("single-instance emit open-files failed: {error}"),
                            );
                        }
                    }
                }
            },
        ))
        .plugin(tauri_plugin_dialog::init())
        // Windows' Snap Layouts over the title bar's Maximize, which `@fuzen/ui` draws.
        .plugin(tauri_plugin_fuzen_title_bar::init());
    let mut builder = updaterPlugin.register(builder);
    let mut context = tauri::generate_context!();
    tauri_plugin_fuzen_dev::apply_channel(&mut context, IS_DEV_BUILD);
    if IS_DEV_BUILD {
        builder = builder.plugin(tauri_plugin_fuzen_dev::init());
    }
    builder
        .setup(move |app| {
            if gracefulCloseRequested {
                app.handle().exit(0);
                return Ok(());
            }
            if let Ok(mut slot) = setupWindowStateHandle.lock() {
                *slot = Some(app.handle().clone());
            }
            if !IS_DEV_BUILD && !associationIds.is_empty() {
                if let Err(error) = fuzen_launch::refresh_file_associations(
                    &fuzen_launch::WindowsRegistry,
                    &markdownBbcodeAssociationsSpec(),
                    &setupExecutablePath,
                    Some(&associationIds),
                    Some(false),
                    isPortable,
                ) {
                    eprintln!("File association refresh failed: {error}");
                }
            }
            app.manage(AppState {
                dataDirectory: setupDataDirectory.clone(),
                otherDataDirectory: setupOtherDataDirectory.clone(),
                dataLocation,
                installStatus,
                canUseLocalData,
                writeLock: Mutex::new(()),
                isPortable,
                executablePath: setupExecutablePath.clone(),
                updaterBusy: setupUpdaterBusy.clone(),
            });
            let windowStatePath = setupDataDirectory.join("window-state.json");
            app.handle().plugin(
                tauri_plugin_window_state::Builder::default()
                    .with_filename(windowStatePath.to_string_lossy().into_owned())
                    .with_state_flags(windowStateFlags())
                    .skip_initial_state("main")
                    .build(),
            )?;
            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title(APP_NAME)
            .inner_size(1120.0, 800.0)
            .min_inner_size(720.0, 480.0)
            // The app header is the title bar (index.html `#title-bar`); Tauri keeps native edge resizing and the shadow.
            .decorations(false)
            .visible(false)
            .theme(windowTheme(readThemePreference(&setupDataDirectory)))
            .data_directory(setupDataDirectory.join("webview"))
            .build()?;
            configureContextMenuFilter(&window);
            let _ = window.restore_state(windowStateFlags());
            rescueWindowIfOffScreen(&window);
            // The window is created hidden. This shows it, or puts it back as it was after a background update.
            let _ = tauri_plugin_fuzen_updater::show_window_on_startup(&window);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.emit("request-close", ());
            } else if let tauri::WindowEvent::Focused(true) = event {
                let _ = window.emit("window-focused", ());
            } else if let tauri::WindowEvent::DragDrop(dragEvent) = event {
                match dragEvent {
                    tauri::DragDropEvent::Enter { .. } => {
                        let _ = window.emit("file-drag", true);
                    }
                    tauri::DragDropEvent::Leave => {
                        let _ = window.emit("file-drag", false);
                    }
                    tauri::DragDropEvent::Drop { paths, .. } => {
                        let _ = window.emit("file-drag", false);
                        if !paths.is_empty() {
                            let state = window.state::<PendingState>();
                            if let Ok(mut pendingPaths) = state.pendingPaths.lock() {
                                pendingPaths.extend(
                                    paths.iter().map(|path| path.to_string_lossy().into_owned()),
                                );
                            }
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                            let _ = window.emit("open-files", ());
                        }
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_file,
            keep_opened_copy,
            save_file,
            load_session,
            save_session,
            take_pending_paths,
            finish_close,
            open_external_url,
            path_info,
            list_directory,
            search_directory,
            index_workspace_files,
            create_file,
            create_directory,
            rename_path,
            delete_path,
            fetch_remote_image,
            reveal_in_explorer,
            app_runtime_info,
            get_theme_preference,
            set_theme_preference,
            list_editor_fonts,
            load_style_presets,
            save_style_presets,
            set_updater_busy,
            open_data_folder,
            move_data_location,
            get_file_associations_status,
            apply_file_associations,
            open_default_apps
        ])
        .run(context)
        .expect("Could not start Markdown BBCode. Ensure Microsoft Edge WebView2 is installed and the application folder is writable.");
}

// ==> Section 4 - Persistence Regression Tests <==
#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn keeps_a_copy_of_each_opened_file_only_when_it_changed() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("Page.md");
        let copiesFolder = root.path().join("opened-copies");
        let copies = || {
            let fileFolder = fs::read_dir(&copiesFolder)
                .unwrap()
                .next()
                .unwrap()
                .unwrap();
            let mut paths: Vec<PathBuf> = fs::read_dir(fileFolder.path())
                .unwrap()
                .map(|entry| entry.unwrap().path())
                .collect();
            paths.sort();
            paths
        };
        fs::write(&file, b"First\r\n").unwrap();
        keepOpenedCopy(&copiesFolder, &file).unwrap();
        keepOpenedCopy(&copiesFolder, &file).unwrap();
        assert_eq!(copies().len(), 1);
        assert_eq!(fs::read(&copies()[0]).unwrap(), b"First\r\n");
        for version in 0..OPENED_COPIES_KEPT + 3 {
            std::thread::sleep(std::time::Duration::from_millis(3));
            fs::write(&file, format!("Version {version}")).unwrap();
            keepOpenedCopy(&copiesFolder, &file).unwrap();
        }
        assert_eq!(copies().len(), OPENED_COPIES_KEPT);
        assert_eq!(
            fs::read_to_string(copies().last().unwrap()).unwrap(),
            format!("Version {}", OPENED_COPIES_KEPT + 2)
        );
    }

    #[test]
    fn lists_distinct_screen_fonts() {
        let fonts = list_editor_fonts();
        assert!(!fonts.is_empty());
        assert!(fonts.windows(2).all(|pair| pair[0] < pair[1]));
        assert!(fonts.iter().all(|face| !face.starts_with('@')));
    }

    #[test]
    fn reads_theme_preference_with_auto_fallback() {
        let directory = std::env::temp_dir().join(format!("mbb-theme-{}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        assert_eq!(readThemePreference(&directory), "auto");
        fs::write(directory.join(APPEARANCE_FILE), br#"{"theme":"dark"}"#).unwrap();
        assert_eq!(readThemePreference(&directory), "dark");
        fs::write(directory.join(APPEARANCE_FILE), br#"{"theme":"purple"}"#).unwrap();
        assert_eq!(readThemePreference(&directory), "auto");
        fs::write(directory.join(APPEARANCE_FILE), b"not json").unwrap();
        assert_eq!(readThemePreference(&directory), "auto");
        assert_eq!(windowTheme("light"), Some(tauri::Theme::Light));
        assert_eq!(windowTheme("auto"), None);
        let _ = fs::remove_dir_all(&directory);
    }

    #[test]
    fn reads_style_presets_with_empty_fallback() {
        let root = tempfile::tempdir().unwrap();
        let empty = serde_json::json!({ "version": 1, "presets": [] });
        assert_eq!(readStylePresets(root.path()), empty);
        fs::write(root.path().join(STYLE_PRESETS_FILE), b"not json").unwrap();
        assert_eq!(readStylePresets(root.path()), empty);
        fs::write(root.path().join(STYLE_PRESETS_FILE), b"[1, 2]").unwrap();
        assert_eq!(readStylePresets(root.path()), empty);
        fs::write(
            root.path().join(STYLE_PRESETS_FILE),
            br#"{"version":1,"presets":[{"name":"Enshrouded H3"}]}"#,
        )
        .unwrap();
        assert_eq!(
            readStylePresets(root.path())["presets"][0]["name"],
            "Enshrouded H3"
        );
    }

    #[test]
    fn creates_directories_without_overwriting_and_keeps_them_listed() {
        let root = tempfile::tempdir().unwrap();
        let created = createDirectoryImpl(&root.path().join("Drafts")).unwrap();
        assert!(root.path().join("Drafts").is_dir());
        assert_eq!(
            createDirectoryImpl(&root.path().join("Drafts"))
                .unwrap_err()
                .kind,
            "exists"
        );
        fs::write(root.path().join("notes.md"), "# Notes").unwrap();
        assert_eq!(
            createDirectoryImpl(&root.path().join("notes.md"))
                .unwrap_err()
                .kind,
            "exists"
        );
        assert!(createDirectoryImpl(&root.path().join("bad:name")).is_err());
        assert!(createDirectoryImpl(&root.path().join("trailing.")).is_err());
        assert_eq!(
            createDirectoryImpl(&root.path().join("missing").join("child"))
                .unwrap_err()
                .kind,
            "missing"
        );

        let hidden = listDirectoryImpl(root.path(), false).unwrap();
        assert!(hidden.entries.iter().all(|entry| entry.name != "Drafts"));
        let kept = listDirectoryKeeping(root.path(), false, &[created.to_uppercase()]).unwrap();
        assert!(kept
            .entries
            .iter()
            .any(|entry| entry.name == "Drafts" && entry.isDir));
    }

    #[test]
    fn validates_external_urls() {
        assert_eq!(
            validateExternalUrl("https://www.nexusmods.com/mods/1").unwrap(),
            "https://www.nexusmods.com/mods/1"
        );
        assert_eq!(
            validateExternalUrl("mailto:author@example.com").unwrap(),
            "mailto:author@example.com"
        );
        assert!(validateExternalUrl("file:///C:/Windows/System32/calc.exe").is_err());
        assert!(validateExternalUrl("javascript:alert(1)").is_err());
        assert!(validateExternalUrl("https://example.com/bad url").is_err());
        assert!(validateExternalUrl("https://example.com/\"quote\"").is_err());
    }

    #[test]
    fn refuses_external_changes_and_missing_files() {
        let directory = tempfile::tempdir().unwrap();
        let filePath = directory.path().join("description.bbcode");
        let initial = writeSnapshot(&filePath, "[b]Original[/b]", None).unwrap();
        fs::write(&filePath, "External edit").unwrap();
        assert_eq!(
            writeSnapshot(&filePath, "My edit", Some(&initial.revision))
                .unwrap_err()
                .kind,
            "conflict"
        );
        assert_eq!(fs::read_to_string(&filePath).unwrap(), "External edit");
        fs::remove_file(&filePath).unwrap();
        assert_eq!(
            writeSnapshot(&filePath, "My edit", Some(&initial.revision))
                .unwrap_err()
                .kind,
            "conflict"
        );
    }

    #[test]
    fn saves_unicode_and_protects_existing_save_as_target() {
        let directory = tempfile::tempdir().unwrap();
        let filePath = directory.path().join("é.bbcode");
        let initial = writeSnapshot(&filePath, "[spoiler]雪 🐈[/spoiler]\r\n", None).unwrap();
        assert_eq!(readSnapshot(&filePath).unwrap().content, initial.content);
        assert_eq!(
            writeSnapshot(&filePath, "Overwrite", None)
                .unwrap_err()
                .kind,
            "conflict"
        );
        let updated = writeSnapshot(&filePath, "Updated", Some(&initial.revision)).unwrap();
        assert_ne!(updated.revision, initial.revision);
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 1);
    }

    #[test]
    fn rejects_non_utf8_without_touching_file() {
        let directory = tempfile::tempdir().unwrap();
        let filePath = directory.path().join("legacy.bbcode");
        fs::write(&filePath, [0xff, 0xfe]).unwrap();
        assert!(readSnapshot(&filePath).is_err());
        assert_eq!(fs::read(&filePath).unwrap(), [0xff, 0xfe]);
    }

    #[test]
    fn lists_directories_filters_extensions_and_toggles_show_all() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir(root.path().join("mod-with-doc")).unwrap();
        fs::write(root.path().join("mod-with-doc").join("readme.md"), "# Mod").unwrap();
        fs::create_dir(root.path().join("textures")).unwrap();
        fs::write(root.path().join("textures").join("diffuse.dds"), "dds").unwrap();
        fs::create_dir(root.path().join("empty-dir")).unwrap();
        fs::create_dir(root.path().join(".git")).unwrap();
        fs::write(root.path().join(".git").join("HEAD"), "ref").unwrap();
        fs::write(root.path().join("notes.txt"), "notes").unwrap();
        fs::write(root.path().join("nexus.bbcode"), "[b]Hi[/b]").unwrap();
        fs::write(root.path().join("page.mdbbcode"), "page").unwrap();
        fs::write(root.path().join("mesh.nif"), "nif").unwrap();

        let filtered = listDirectoryImpl(root.path(), false).unwrap();
        let filteredNames: Vec<&str> = filtered
            .entries
            .iter()
            .map(|entry| entry.name.as_str())
            .collect();
        assert_eq!(
            filteredNames,
            vec!["mod-with-doc", "nexus.bbcode", "notes.txt", "page.mdbbcode"]
        );
        assert_eq!(filtered.entries[1].kind.as_deref(), Some("bbcode"));
        assert_eq!(filtered.entries[2].kind.as_deref(), Some("txt"));
        assert_eq!(filtered.entries[3].kind.as_deref(), Some("markdown"));

        let all = listDirectoryImpl(root.path(), true).unwrap();
        let allNames: Vec<&str> = all
            .entries
            .iter()
            .map(|entry| entry.name.as_str())
            .collect();
        assert!(allNames.contains(&"textures"));
        assert!(allNames.contains(&"empty-dir"));
        assert!(allNames.contains(&".git"));
        assert!(!allNames.contains(&"mesh.nif"));
    }

    #[test]
    fn searches_directories_recursively_skipping_git() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir_all(root.path().join("mods").join("skyrim")).unwrap();
        fs::create_dir_all(root.path().join(".git")).unwrap();
        fs::write(
            root.path()
                .join("mods")
                .join("skyrim")
                .join("load-order.md"),
            "# Order",
        )
        .unwrap();
        fs::write(root.path().join("mods").join("changelog.txt"), "changes").unwrap();
        fs::write(root.path().join(".git").join("ignored.md"), "hidden").unwrap();

        let hits = searchDirectoryImpl(root.path(), "load", 50).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].name, "load-order.md");

        let ignored = searchDirectoryImpl(root.path(), "ignored", 50).unwrap();
        assert!(ignored.is_empty());
    }

    #[test]
    fn moves_folders_and_rejects_descendants_and_collisions() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("source");
        let child = source.join("child");
        let destination = root.path().join("destination");
        fs::create_dir_all(&child).unwrap();
        fs::create_dir(&destination).unwrap();
        fs::write(child.join("note.md"), "body").unwrap();
        assert!(renamePathImpl(&source, &child.join("source")).is_err());
        assert_eq!(
            renamePathImpl(&source, &destination).unwrap_err().kind,
            "exists"
        );
        let moved = destination.join("source");
        renamePathImpl(&source, &moved).unwrap();
        assert_eq!(
            fs::read_to_string(moved.join("child/note.md")).unwrap(),
            "body"
        );
    }

    #[test]
    fn creates_files_without_overwriting_and_renames_safely() {
        let root = tempfile::tempdir().unwrap();
        let first = root.path().join("alpha.md");
        let snapshot = createFileImpl(&first, "# Alpha").unwrap();
        assert_eq!(snapshot.content, "# Alpha");
        assert_eq!(createFileImpl(&first, "dup").unwrap_err().kind, "exists");

        let second = root.path().join("beta.md");
        let renamed = renamePathImpl(&first, &second).unwrap();
        assert!(renamed.ends_with("beta.md"));
        assert!(!first.exists());
        assert_eq!(fs::read_to_string(&second).unwrap(), "# Alpha");

        let third = root.path().join("gamma.md");
        createFileImpl(&third, "# Gamma").unwrap();
        assert_eq!(renamePathImpl(&second, &third).unwrap_err().kind, "exists");
    }

    #[test]
    fn reads_initial_update_mode_and_ignores_data_directory() {
        let root = tempfile::tempdir().unwrap();
        assert_eq!(
            readStartupPreferences(root.path()).0,
            tauri_plugin_fuzen_updater::UpdateMode::Notify
        );
        fs::write(root.path().join("session.json"), b"not json").unwrap();
        assert_eq!(
            readStartupPreferences(root.path()).0,
            tauri_plugin_fuzen_updater::UpdateMode::Notify
        );
        for (raw, expected) in [
            ("manual", tauri_plugin_fuzen_updater::UpdateMode::Manual),
            ("notify", tauri_plugin_fuzen_updater::UpdateMode::Notify),
            ("download", tauri_plugin_fuzen_updater::UpdateMode::Download),
            ("auto", tauri_plugin_fuzen_updater::UpdateMode::Auto),
            ("invalid", tauri_plugin_fuzen_updater::UpdateMode::Notify),
        ] {
            let content = serde_json::json!({ "preferences": { "updateMode": raw, "fileAssociations": [".md", ".txt"] } });
            fs::write(
                root.path().join("session.json"),
                serde_json::to_vec(&content).unwrap(),
            )
            .unwrap();
            let (mode, ids) = readStartupPreferences(root.path());
            assert_eq!(mode, expected);
            assert_eq!(ids, [".md", ".txt"]);
        }
        assert!(ignoredDirName("data"));
        assert!(ignoredDirName("Data"));
        assert!(ignoredDirName("portable-data"));
    }

    #[test]
    fn resolves_offscreen_and_taskbar_window_rescue() {
        let primary = WindowRect {
            x: 0,
            y: 0,
            width: 1920,
            height: 1040,
        };
        let leftMonitor = WindowRect {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1040,
        };

        assert_eq!(
            resolveRescuedWindowRect(
                WindowRect {
                    x: 100,
                    y: 80,
                    width: 1120,
                    height: 800,
                },
                &[primary],
                Some(primary),
            ),
            None
        );

        assert_eq!(
            resolveRescuedWindowRect(
                WindowRect {
                    x: -1700,
                    y: 60,
                    width: 1120,
                    height: 800,
                },
                &[primary, leftMonitor],
                Some(primary),
            ),
            None
        );

        // Aero-snapped half with invisible DWM shadow overhang remains untouched.
        assert_eq!(
            resolveRescuedWindowRect(
                WindowRect {
                    x: -7,
                    y: 0,
                    width: 974,
                    height: 1047,
                },
                &[primary],
                Some(primary),
            ),
            None
        );

        // Disconnected secondary monitor falls back centered onto the primary monitor.
        assert_eq!(
            resolveRescuedWindowRect(
                WindowRect {
                    x: 2500,
                    y: 120,
                    width: 1120,
                    height: 800,
                },
                &[primary],
                Some(primary),
            ),
            Some(WindowRect {
                x: 400,
                y: 120,
                width: 1120,
                height: 800,
            })
        );

        // Title bar dragged off top edge clamps back inside work area.
        assert_eq!(
            resolveRescuedWindowRect(
                WindowRect {
                    x: 200,
                    y: -35,
                    width: 1120,
                    height: 800,
                },
                &[primary],
                Some(primary),
            ),
            Some(WindowRect {
                x: 200,
                y: 0,
                width: 1120,
                height: 800,
            })
        );

        // Title bar pushed behind bottom taskbar clamps upward cleanly.
        assert_eq!(
            resolveRescuedWindowRect(
                WindowRect {
                    x: 200,
                    y: 1025,
                    width: 1120,
                    height: 800,
                },
                &[primary],
                Some(primary),
            ),
            Some(WindowRect {
                x: 200,
                y: 240,
                width: 1120,
                height: 800,
            })
        );

        // Barely protruding left sliver rescues inside right monitor boundary.
        assert_eq!(
            resolveRescuedWindowRect(
                WindowRect {
                    x: 1880,
                    y: 100,
                    width: 1120,
                    height: 800,
                },
                &[primary],
                Some(primary),
            ),
            Some(WindowRect {
                x: 800,
                y: 100,
                width: 1120,
                height: 800,
            })
        );

        // Oversized window on smaller display shrinks to fit cleanly inside work area.
        let laptop = WindowRect {
            x: 0,
            y: 0,
            width: 1366,
            height: 728,
        };
        assert_eq!(
            resolveRescuedWindowRect(
                WindowRect {
                    x: 50,
                    y: 50,
                    width: 1920,
                    height: 1080,
                },
                &[laptop],
                Some(laptop),
            ),
            Some(laptop)
        );

        assert_eq!(
            resolveRescuedWindowRect(
                WindowRect {
                    x: 2500,
                    y: 120,
                    width: 1120,
                    height: 800,
                },
                &[],
                None,
            ),
            None
        );
    }

    #[test]
    fn detects_graceful_close_flag_and_ignores_it_as_path() {
        assert!(hasGracefulCloseFlag(["--graceful-close"]));
        assert!(hasGracefulCloseFlag(["notes.md", "--graceful-close"]));
        assert!(!hasGracefulCloseFlag(["notes.md", "--other-flag"]));
        assert!(hasNoDeelevateFlag(["--no-deelevate"]));
        assert!(!hasNoDeelevateFlag(["notes.md"]));

        assert!(shouldAttemptDeelevate(["doc.md"], false, false));
        assert!(!shouldAttemptDeelevate(["--graceful-close"], false, false));
        assert!(!shouldAttemptDeelevate(
            ["--no-deelevate", "doc.md"],
            false,
            false
        ));
        assert!(!shouldAttemptDeelevate(["doc.md"], true, false));
        assert!(!shouldAttemptDeelevate(["doc.md"], false, true));

        let args = vec![
            "--graceful-close".to_owned(),
            "--no-deelevate".to_owned(),
            "--move-data".to_owned(),
            "local".to_owned(),
            "4242".to_owned(),
            "--fuzen-wait-pid=4242".to_owned(),
            "--fuzen-updated=background".to_owned(),
            "".to_owned(),
            "   ".to_owned(),
            "doc.md".to_owned(),
            "-notes.md".to_owned(),
        ];
        let paths = argumentPaths(args.into_iter(), Path::new(r"C:\Workspace"));
        assert_eq!(
            paths,
            vec![
                r"C:\Workspace\doc.md".to_owned(),
                r"C:\Workspace\-notes.md".to_owned(),
            ]
        );
    }

    #[test]
    fn quotes_windows_deelevate_command_line_safely() {
        assert_eq!(quoteWindowsArg("simple.md"), "simple.md");
        assert_eq!(quoteWindowsArg(""), "\"\"");
        assert_eq!(
            quoteWindowsArg(r"C:\My Docs\readme.md"),
            "\"C:\\My Docs\\readme.md\""
        );
        assert_eq!(quoteWindowsArg("a\"b"), "\"a\\\"b\"");
        assert_eq!(quoteWindowsArg("trail\\"), "trail\\");
        assert_eq!(quoteWindowsArg("trail dir\\"), "\"trail dir\\\\\"");
        assert_eq!(quoteWindowsArg("-notes.md"), "-notes.md");

        let cmd = buildDeelevateCommandLine(
            Path::new(r"D:\Apps\Markdown BBCode\Markdown BBCode.exe"),
            &[
                r"C:\My Docs\guide.md".to_owned(),
                "-notes.md".to_owned(),
                "--no-deelevate".to_owned(),
            ],
        );
        assert_eq!(
            cmd,
            "\"D:\\Apps\\Markdown BBCode\\Markdown BBCode.exe\" --no-deelevate \"C:\\My Docs\\guide.md\" -notes.md"
        );
    }

    #[test]
    fn bounds_diagnostic_log_size() {
        let dir = tempfile::tempdir().unwrap();
        for index in 0..300 {
            appendDiagnosticLog(dir.path(), &format!("entry-{index:03} {}", "x".repeat(120)));
        }
        let log = fs::read_to_string(dir.path().join(DIAGNOSTIC_LOG_FILE)).unwrap();
        assert!(log.len() <= MAX_DIAGNOSTIC_LOG_BYTES);
        assert!(log.contains("entry-299"));
        assert!(!log.contains("entry-000"));
    }

    #[test]
    fn handles_hard_links_and_preserves_link_on_save() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let original = outside.path().join("source.md");
        fs::write(&original, "Initial hard-linked text").unwrap();

        let subDir = root.path().join("linked-mod");
        fs::create_dir(&subDir).unwrap();
        let hardLink = subDir.join("readme.md");
        if fs::hard_link(&original, &hardLink).is_err() {
            return;
        }

        let rootListing = listDirectoryImpl(root.path(), false).unwrap();
        assert_eq!(rootListing.entries.len(), 1);
        assert_eq!(rootListing.entries[0].name, "linked-mod");
        assert!(rootListing.entries[0].isDir);
        assert!(rootListing.entries[0].hasReadable);

        let subListing = listDirectoryImpl(&subDir, false).unwrap();
        assert_eq!(subListing.entries.len(), 1);
        assert_eq!(subListing.entries[0].name, "readme.md");
        assert_eq!(subListing.entries[0].kind.as_deref(), Some("markdown"));

        let hits = searchDirectoryImpl(root.path(), "readme", 50).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].name, "readme.md");

        let snap = readSnapshot(&hardLink).unwrap();
        assert_eq!(snap.content, "Initial hard-linked text");
        let saved =
            writeSnapshot(&hardLink, "Updated via hard link", Some(&snap.revision)).unwrap();
        assert_eq!(saved.content, "Updated via hard link");
        assert_eq!(
            fs::read_to_string(&original).unwrap(),
            "Updated via hard link"
        );
        #[cfg(target_os = "windows")]
        assert_eq!(fileLinkCount(&hardLink), Some(2));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn handles_directory_junctions_and_prevents_cycles() {
        let root = tempfile::tempdir().unwrap();
        let external = tempfile::tempdir().unwrap();
        fs::write(external.path().join("guide.md"), "# Junction Guide").unwrap();

        let junction = root.path().join("junction-mod");
        let status = std::process::Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &junction.to_string_lossy(),
                &external.path().to_string_lossy(),
            ])
            .output()
            .unwrap();
        assert!(
            status.status.success(),
            "mklink /J failed: {}",
            String::from_utf8_lossy(&status.stderr)
        );

        let cycle = external.path().join("back-to-root");
        let cycleStatus = std::process::Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &cycle.to_string_lossy(),
                &root.path().to_string_lossy(),
            ])
            .output()
            .unwrap();
        assert!(cycleStatus.status.success());

        let rootListing = listDirectoryImpl(root.path(), false).unwrap();
        assert!(rootListing
            .entries
            .iter()
            .any(|entry| entry.name == "junction-mod" && entry.isDir && entry.hasReadable));

        let subListing = listDirectoryImpl(&junction, false).unwrap();
        assert!(subListing.root.ends_with("junction-mod"));
        assert!(subListing
            .entries
            .iter()
            .any(|entry| entry.name == "guide.md" && entry.kind.as_deref() == Some("markdown")));

        let hits = searchDirectoryImpl(root.path(), "guide", 50).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].name, "guide.md");
        assert!(hits[0].path.contains("junction-mod"));
    }

    #[test]
    fn handles_file_and_directory_symlinks_when_permitted() {
        let root = tempfile::tempdir().unwrap();
        let external = tempfile::tempdir().unwrap();
        let targetMd = external.path().join("target.md");
        let targetDds = external.path().join("diffuse.dds");
        let targetSubDir = external.path().join("nested-docs");
        fs::write(&targetMd, "# Linked Markdown").unwrap();
        fs::write(&targetDds, "dds").unwrap();
        fs::create_dir(&targetSubDir).unwrap();
        fs::write(targetSubDir.join("sub.txt"), "Hello").unwrap();

        let mdLink = root.path().join("notes.md");
        let otherMdLink = root.path().join("other.md");
        let aliasLink = root.path().join("README");
        let ddsAliasLink = root.path().join("texture-alias");
        let brokenLink = root.path().join("broken.md");
        let dirLink = root.path().join("docs-link");

        #[cfg(target_os = "windows")]
        let createFileSym = |link: &Path, target: &Path| -> std::io::Result<()> {
            std::os::windows::fs::symlink_file(target, link)
        };
        #[cfg(not(target_os = "windows"))]
        let createFileSym = |link: &Path, target: &Path| -> std::io::Result<()> {
            std::os::unix::fs::symlink(target, link)
        };
        #[cfg(target_os = "windows")]
        let createDirSym = |link: &Path, target: &Path| -> std::io::Result<()> {
            std::os::windows::fs::symlink_dir(target, link)
        };
        #[cfg(not(target_os = "windows"))]
        let createDirSym = |link: &Path, target: &Path| -> std::io::Result<()> {
            std::os::unix::fs::symlink(target, link)
        };

        if let Err(err) = createFileSym(&mdLink, &targetMd) {
            if err.kind() == std::io::ErrorKind::PermissionDenied {
                return;
            }
            panic!("Unexpected symlink creation error: {err}");
        }
        createFileSym(&otherMdLink, &targetMd).unwrap();
        createFileSym(&aliasLink, &targetMd).unwrap();
        createFileSym(&ddsAliasLink, &targetDds).unwrap();
        createFileSym(&brokenLink, &external.path().join("missing.md")).unwrap();
        createDirSym(&dirLink, &targetSubDir).unwrap();

        let listing = listDirectoryImpl(root.path(), false).unwrap();
        let names: Vec<&str> = listing
            .entries
            .iter()
            .map(|entry| entry.name.as_str())
            .collect();
        assert!(names.contains(&"docs-link"));
        assert!(names.contains(&"notes.md"));
        assert!(names.contains(&"README"));
        assert!(!names.contains(&"texture-alias"));
        assert!(!names.contains(&"broken.md"));

        let aliasInfo = pathInfoImpl(&aliasLink).unwrap();
        assert!(aliasInfo.exists);
        assert!(!aliasInfo.isDir);
        assert_eq!(aliasInfo.kind.as_deref(), Some("markdown"));

        let snap = readSnapshot(&aliasLink).unwrap();
        assert!(snap.path.ends_with("README"));
        assert_eq!(snap.content, "# Linked Markdown");

        let saved = writeSnapshot(&mdLink, "# Edited via Symlink", Some(&snap.revision)).unwrap();
        assert!(saved.path.ends_with("notes.md"));
        assert_eq!(
            fs::read_to_string(&targetMd).unwrap(),
            "# Edited via Symlink"
        );
        assert!(fs::symlink_metadata(&mdLink)
            .unwrap()
            .file_type()
            .is_symlink());

        assert_eq!(
            renamePathImpl(&mdLink, &otherMdLink).unwrap_err().kind,
            "exists"
        );
        let renamedLink = root.path().join("renamed-notes.md");
        let renamedPath = renamePathImpl(&mdLink, &renamedLink).unwrap();
        assert!(renamedPath.ends_with("renamed-notes.md"));
        assert!(fs::symlink_metadata(&renamedLink)
            .unwrap()
            .file_type()
            .is_symlink());
    }

    #[test]
    fn shows_dist_and_build_only_when_containing_readable_files() {
        let root = tempfile::tempdir().unwrap();
        let external = tempfile::tempdir().unwrap();
        let distDir = root.path().join("Dist");
        let buildDir = root.path().join("Build");
        let nodeModules = root.path().join("node_modules");
        let targetDir = root.path().join("target");
        fs::create_dir_all(&distDir).unwrap();
        fs::create_dir_all(&buildDir).unwrap();
        fs::create_dir_all(&nodeModules).unwrap();
        fs::create_dir_all(&targetDir).unwrap();

        fs::write(distDir.join("notes.mdbbcode"), "# Dist Notes").unwrap();
        fs::write(distDir.join("cover.png"), "png").unwrap();
        fs::write(buildDir.join("archive.zip"), "zip").unwrap();
        fs::write(buildDir.join("preview.png"), "png").unwrap();
        fs::write(nodeModules.join("readme.md"), "# Ignored").unwrap();
        fs::write(targetDir.join("notes.md"), "# Ignored").unwrap();

        let externalDesc = external.path().join("Nexus Description.mdbbcode");
        fs::write(&externalDesc, "# Linked Description").unwrap();
        let symlinkedDesc = distDir.join("Auto Doors - Nexus Description.mdbbcode");
        #[cfg(target_os = "windows")]
        let symResult = std::os::windows::fs::symlink_file(&externalDesc, &symlinkedDesc);
        #[cfg(not(target_os = "windows"))]
        let symResult = std::os::unix::fs::symlink(&externalDesc, &symlinkedDesc);
        let symlinkCreated = match symResult {
            Ok(()) => true,
            Err(err) if err.kind() == std::io::ErrorKind::PermissionDenied => false,
            Err(err) => panic!("Unexpected symlink creation error: {err}"),
        };

        let rootListing = listDirectoryImpl(root.path(), false).unwrap();
        let rootNames: Vec<&str> = rootListing
            .entries
            .iter()
            .map(|entry| entry.name.as_str())
            .collect();
        assert!(rootListing
            .entries
            .iter()
            .any(|entry| entry.name == "Dist" && entry.isDir && entry.hasReadable));
        assert!(!rootNames.contains(&"Build"));
        assert!(!rootNames.contains(&"node_modules"));
        assert!(!rootNames.contains(&"target"));

        let distListing = listDirectoryImpl(&distDir, false).unwrap();
        let distNames: Vec<&str> = distListing
            .entries
            .iter()
            .map(|entry| entry.name.as_str())
            .collect();
        assert!(distNames.contains(&"notes.mdbbcode"));
        assert!(!distNames.contains(&"cover.png"));
        if symlinkCreated {
            assert!(distNames.contains(&"Auto Doors - Nexus Description.mdbbcode"));
        }

        let hits = searchDirectoryImpl(root.path(), "notes", 50).unwrap();
        let hitPaths: Vec<&str> = hits.iter().map(|entry| entry.path.as_str()).collect();
        assert!(hits
            .iter()
            .any(|entry| entry.name == "notes.mdbbcode" && entry.path.contains("Dist")));
        assert!(!hitPaths.iter().any(|p| p.contains("target")));

        let allHits = searchDirectoryImpl(root.path(), "readme", 50).unwrap();
        assert!(allHits.is_empty());

        let allListing = listDirectoryImpl(root.path(), true).unwrap();
        let allNames: Vec<&str> = allListing
            .entries
            .iter()
            .map(|entry| entry.name.as_str())
            .collect();
        assert!(allNames.contains(&"Dist"));
        assert!(allNames.contains(&"Build"));
        assert!(allNames.contains(&"node_modules"));
        assert!(allNames.contains(&"target"));
    }

    fn menuItem(name: &str) -> ContextMenuEntry {
        ContextMenuEntry {
            name: name.into(),
            isSeparator: false,
        }
    }

    fn menuSeparator() -> ContextMenuEntry {
        ContextMenuEntry {
            name: "other".into(),
            isSeparator: true,
        }
    }

    #[test]
    fn context_menu_suppresses_non_editable_without_selection() {
        let entries = vec![
            menuItem("back"),
            menuItem("reload"),
            menuSeparator(),
            menuItem("saveAs"),
            menuItem("print"),
            menuItem("selectAll"),
            menuItem("inspectElement"),
        ];
        let (removals, suppress) = planContextMenuRemovals(&entries, false, false);
        assert!(suppress);
        assert_eq!(removals, vec![0, 1, 2, 3, 4, 5, 6]);
    }

    #[test]
    fn context_menu_keeps_only_copy_for_readonly_selection() {
        let entries = vec![
            menuItem("copy"),
            menuItem("copyLink"),
            menuSeparator(),
            menuItem("searchWebFor"),
            menuItem("print"),
            menuItem("share"),
            menuItem("webCapture"),
            menuItem("inspectElement"),
        ];
        let (removals, suppress) = planContextMenuRemovals(&entries, false, true);
        assert!(!suppress);
        assert_eq!(removals, vec![1, 2, 3, 4, 5, 6, 7]);
    }

    #[test]
    fn context_menu_keeps_edit_and_spellcheck_and_normalizes_separators() {
        let entries = vec![
            menuSeparator(),
            menuItem("emoji"),
            menuItem("spellCheck"),
            menuItem("spellcheck"),
            menuItem("addToDictionary"),
            menuSeparator(),
            menuItem("writingAssistance"),
            menuSeparator(),
            menuItem("undo"),
            menuItem("redo"),
            menuItem("cut"),
            menuItem("copy"),
            menuItem("paste"),
            menuItem("pasteAndMatchStyle"),
            menuItem("pasteAsPlainText"),
            menuItem("selectAll"),
            menuSeparator(),
            menuItem("rewrite"),
            menuItem("askCopilot"),
            menuItem("back"),
            menuItem("reload"),
            menuItem("saveAs"),
            menuItem("print"),
            menuItem("share"),
            menuItem("webCapture"),
            menuItem("readAloud"),
            menuItem("inspectElement"),
            menuItem("other"),
            menuItem("extension"),
            menuSeparator(),
        ];
        let (removals, suppress) = planContextMenuRemovals(&entries, true, false);
        assert!(!suppress);
        assert_eq!(
            removals,
            vec![0, 1, 6, 7, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        );
    }

    #[test]
    fn context_menu_suppresses_when_all_items_are_clutter() {
        let entries = vec![
            menuSeparator(),
            menuItem("reload"),
            menuItem("print"),
            menuItem("inspectElement"),
            menuSeparator(),
        ];
        let (removals, suppress) = planContextMenuRemovals(&entries, true, true);
        assert!(suppress);
        assert_eq!(removals, vec![0, 1, 2, 3, 4]);
    }

    #[test]
    fn indexes_workspace_files_with_depth_and_dedup() {
        let root = std::env::temp_dir().join(format!("mbb-index-{}", std::process::id()));
        let sub = root.join("sub");
        let deep = sub.join("deep");
        let ignoredDir = root.join("node_modules");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&deep).unwrap();
        fs::create_dir_all(&ignoredDir).unwrap();
        fs::write(root.join("top.md"), "# Top").unwrap();
        fs::write(sub.join("guide.mdbbcode"), "# Guide").unwrap();
        fs::write(deep.join("nested.txt"), "note").unwrap();
        fs::write(ignoredDir.join("hidden.md"), "skip").unwrap();
        fs::write(root.join("binary.exe"), "skip").unwrap();

        let shallow = indexWorkspaceFilesImpl(std::slice::from_ref(&root), 1, 500);
        let shallowFiles: Vec<&str> = shallow
            .iter()
            .filter(|entry| !entry.isDir)
            .map(|entry| entry.name.as_str())
            .collect();
        let shallowDirs: Vec<&str> = shallow
            .iter()
            .filter(|entry| entry.isDir)
            .map(|entry| entry.name.as_str())
            .collect();
        assert_eq!(shallowFiles, vec!["guide.mdbbcode", "top.md"]);
        assert!(shallowDirs.contains(&"sub"));
        assert!(shallowDirs.contains(&"deep"));
        assert!(!shallowDirs.contains(&"node_modules"));

        let overlapping = indexWorkspaceFilesImpl(&[sub.clone(), root.clone()], 5, 500);
        let paths: Vec<&str> = overlapping
            .iter()
            .map(|entry| entry.name.as_str())
            .collect();
        assert_eq!(
            paths
                .iter()
                .filter(|&&name| name == "guide.mdbbcode")
                .count(),
            1
        );
        assert!(paths.contains(&"nested.txt"));
        assert!(!paths.contains(&"hidden.md"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn validates_deletable_paths_safely() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("notes.md");
        let dir = root.path().join("docs");
        fs::write(&file, "# Notes").unwrap();
        fs::create_dir(&dir).unwrap();
        assert!(validateDeletablePath(&file).is_ok());
        assert!(validateDeletablePath(&dir).is_ok());

        let missing = root.path().join("missing.md");
        let errMissing = validateDeletablePath(&missing).unwrap_err();
        assert_eq!(errMissing.kind, "missing");

        #[cfg(windows)]
        {
            assert!(validateDeletablePath(Path::new("C:\\")).is_err());
            assert!(validateDeletablePath(Path::new("\\\\server\\share")).is_err());
        }
    }

    #[test]
    fn validates_remote_image_urls() {
        assert!(validateRemoteImageUrl("https://images.steamusercontent.com/ugc/123/456/").is_ok());
        assert!(
            validateRemoteImageUrl("http://staticdelivery.nexusmods.com/mods/1/images/2").is_ok()
        );
        assert!(validateRemoteImageUrl("file:///C:/secret.png").is_err());
        assert!(validateRemoteImageUrl("data:image/png;base64,AAA").is_err());
        assert!(validateRemoteImageUrl("https://user:pass@example.com/pic.png").is_err());
        assert!(validateRemoteImageUrl("http://localhost:8080/a.png").is_err());
        assert!(validateRemoteImageUrl("http://127.0.0.1/a.png").is_err());
        assert!(validateRemoteImageUrl("http://192.168.1.5/a.png").is_err());
        assert!(validateRemoteImageUrl("http://10.0.0.1/a.png").is_err());
        assert!(validateRemoteImageUrl("http://169.254.169.254/latest/meta-data").is_err());
        assert!(validateRemoteImageUrl("http://[::1]/a.png").is_err());
    }

    #[test]
    fn manages_opt_in_windows_file_associations_with_ownership_safety() {
        let spec = markdownBbcodeAssociationsSpec();
        let defaultIds: Vec<&str> = spec
            .entries
            .iter()
            .filter(|entry| entry.default_selected)
            .map(|entry| entry.id.as_str())
            .collect();
        assert_eq!(defaultIds, vec![".md", ".markdown", ".mdbbcode"]);

        let registry = fuzen_launch::FakeRegistry::default();
        let exeA = Path::new(r"D:\Apps\Markdown BBCode\Markdown BBCode.exe");
        let exeB = Path::new(r"C:\Other\Markdown BBCode.exe");

        // Fresh opt-in status reports unregistered and empty effectiveIds.
        let initial = fuzen_launch::file_associations_status(
            &registry,
            &spec,
            exeA,
            Some(&[]),
            Some(false),
            true,
        );
        assert!(!initial.registered);
        assert!(initial.effective_ids.is_empty());

        let selected = vec![".md".to_owned(), ".mdbbcode".to_owned()];
        fuzen_launch::apply_file_associations(&registry, &spec, exeA, &selected).unwrap();
        let active = fuzen_launch::file_associations_status(
            &registry,
            &spec,
            exeA,
            Some(&selected),
            Some(false),
            true,
        );
        assert!(active.registered);
        assert!(active.owned_by_this_copy);
        assert_eq!(active.effective_ids, selected);

        // Unregistering from a different copy leaves exeA's registration intact.
        fuzen_launch::unregister_file_associations(&registry, &spec, exeB).unwrap();
        assert!(fuzen_launch::is_associations_registered(&registry, &spec));

        // Unregistering from the owning copy removes its handlers cleanly.
        fuzen_launch::unregister_file_associations(&registry, &spec, exeA).unwrap();
        assert!(!fuzen_launch::is_associations_registered(&registry, &spec));

        // `--remove-handlers` is ignored as a document path argument.
        let paths = argumentPaths(
            [
                fuzen_launch::REMOVE_HANDLERS_ARG.to_owned(),
                "doc.md".to_owned(),
            ]
            .into_iter(),
            Path::new(r"C:\Workspace"),
        );
        assert_eq!(paths, vec![r"C:\Workspace\doc.md".to_owned()]);
    }
}
