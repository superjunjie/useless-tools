use std::{
    collections::hash_map::DefaultHasher,
    fs,
    hash::{Hash, Hasher},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::{process::Command, thread};

use base64::{engine::general_purpose::STANDARD, Engine as _};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use clipboard_rs::{
    common::RustImage, Clipboard, ClipboardContext, ClipboardHandler, ClipboardWatcher,
    ClipboardWatcherContext, RustImageData,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use url::Url;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod vault;

const HISTORY_FILE: &str = "clipboard_history.json";
const HISTORY_BACKUP_DIR: &str = "uselessToolsBackup";
const IMAGES_DIR: &str = "clipboard-images";
const LINK_ICONS_DIR: &str = "link-icons";
const HISTORY_LIMIT: usize = 1000;
const MAX_PAGE_SIZE: u32 = 5000;
const THUMBNAIL_SIZE: u32 = 240;
const FAVICON_MAX_BYTES: usize = 512 * 1024;
const FAVICON_HTML_MAX_BYTES: usize = 512 * 1024;
const FAVICON_ICON_CANDIDATE_LIMIT: usize = 8;
const FAVICON_CACHE_TTL: Duration = Duration::from_secs(30 * 24 * 60 * 60);
const CLIPBOARD_UPDATED_EVENT: &str = "clipboard-updated";
const DEFAULT_SOURCE: &str = "系统剪贴板";
const FAVICON_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 uselessTools/0.2";

static ID_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClipboardItem {
    id: String,
    kind: String,
    content: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default = "default_source")]
    source: String,
    created_at: i64,
    #[serde(default)]
    favorite: bool,
    #[serde(default)]
    favorite_name: Option<String>,
    #[serde(default)]
    image_path: Option<String>,
    #[serde(default)]
    thumbnail_path: Option<String>,
    #[serde(default)]
    image_width: Option<u32>,
    #[serde(default)]
    image_height: Option<u32>,
    #[serde(default)]
    file_size: Option<u64>,
    #[serde(default)]
    file_count: Option<u32>,
    #[serde(default)]
    content_hash: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    image_data: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    thumbnail_data: Option<String>,
}

fn default_source() -> String {
    DEFAULT_SOURCE.to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CategoryCounts {
    all: u32,
    text: u32,
    link: u32,
    image: u32,
    document: u32,
    favorite: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClipboardPage {
    items: Vec<ClipboardItem>,
    total: u32,
    page: u32,
    page_size: u32,
    total_pages: u32,
    counts: CategoryCounts,
}

struct HistoryStore {
    items: Vec<ClipboardItem>,
    data_dir: PathBuf,
    images_dir: PathBuf,
    link_icons_dir: PathBuf,
    backup_path: Option<PathBuf>,
}

struct AppState {
    store: HistoryStore,
    last_signature: Option<String>,
    monitoring_enabled: bool,
}

enum CapturedClipboard {
    Files(Vec<String>),
    Image {
        png: Vec<u8>,
        width: u32,
        height: u32,
    },
    Text(String),
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or_default()
}

fn next_id() -> String {
    let duration = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let counter = ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!(
        "clip-{}-{}-{}",
        duration.as_millis(),
        duration.subsec_nanos(),
        counter
    )
}

fn hash_parts(kind: &str, data: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    kind.hash(&mut hasher);
    data.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

fn normalized_link(raw: &str) -> Option<String> {
    let value = raw.trim();
    if value.is_empty() || value.chars().any(char::is_whitespace) {
        return None;
    }
    let lower = value.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        Some(value.to_string())
    } else if lower.starts_with("www.") && value.len() > 4 {
        Some(format!("https://{value}"))
    } else {
        None
    }
}

fn classify_text(text: &str) -> (&'static str, String) {
    if normalized_link(text).is_some() {
        ("link", text.trim().to_string())
    } else {
        ("text", text.to_string())
    }
}

fn file_name_from_path(path: &str) -> String {
    Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| path.to_string())
}

fn matches_category(item: &ClipboardItem, category: &str) -> bool {
    match category {
        "favorite" => item.favorite,
        "text" | "link" | "image" | "document" => item.kind == category,
        _ => true,
    }
}

fn matches_query(item: &ClipboardItem, query: &str) -> bool {
    if query.is_empty() {
        return true;
    }
    item.content.to_lowercase().contains(query)
        || item
            .title
            .as_deref()
            .unwrap_or_default()
            .to_lowercase()
            .contains(query)
        || item
            .favorite_name
            .as_deref()
            .unwrap_or_default()
            .to_lowercase()
            .contains(query)
}

fn parse_history_items(bytes: &[u8]) -> Option<Vec<ClipboardItem>> {
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    let value: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let entries = match value {
        serde_json::Value::Array(entries) => entries,
        serde_json::Value::Object(mut object) => object
            .remove("items")
            .and_then(|items| items.as_array().cloned())?,
        _ => return None,
    };
    Some(
        entries
            .into_iter()
            .filter_map(|entry| serde_json::from_value::<ClipboardItem>(entry).ok())
            .collect(),
    )
}

fn merge_history_items(
    primary: Vec<ClipboardItem>,
    backup: Vec<ClipboardItem>,
) -> Vec<ClipboardItem> {
    let mut merged = primary;
    for item in merged.iter_mut() {
        if item.content_hash.is_empty() {
            item.content_hash = hash_parts(&item.kind, item.content.as_bytes());
        }
    }

    for mut item in backup {
        if item.content_hash.is_empty() {
            item.content_hash = hash_parts(&item.kind, item.content.as_bytes());
        }
        if let Some(existing) = merged
            .iter_mut()
            .find(|existing| existing.content_hash == item.content_hash)
        {
            if item.favorite {
                existing.favorite = true;
                if existing.favorite_name.is_none() {
                    existing.favorite_name = item.favorite_name;
                }
            }
            if existing.kind == "image" {
                let primary_image_missing = existing
                    .image_path
                    .as_deref()
                    .map(|path| !Path::new(path).exists())
                    .unwrap_or(true);
                let backup_image_exists = item
                    .image_path
                    .as_deref()
                    .map(|path| Path::new(path).exists())
                    .unwrap_or(false);
                if primary_image_missing && backup_image_exists {
                    existing.image_path = item.image_path;
                    existing.thumbnail_path = item.thumbnail_path;
                }
            }
        } else {
            merged.push(item);
        }
    }
    merged
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("无法创建数据目录：{error}"))?;
    }
    let temp_path = path.with_file_name(format!(
        "{}.tmp",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("clipboard_history")
    ));
    let write_result = (|| -> std::io::Result<()> {
        let mut file = fs::File::create(&temp_path)?;
        file.write_all(bytes)?;
        file.sync_all()
    })();
    if let Err(error) = write_result {
        let _ = fs::remove_file(&temp_path);
        return Err(format!("无法写入剪贴板历史：{error}"));
    }
    if let Err(error) = fs::rename(&temp_path, path) {
        let _ = fs::remove_file(&temp_path);
        return Err(format!("无法替换剪贴板历史文件：{error}"));
    }
    Ok(())
}

impl HistoryStore {
    fn load(app: &AppHandle) -> Self {
        let data_dir = app
            .path()
            .app_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("com.superjunjie.uselesstools"));
        let backup_path = app
            .path()
            .local_data_dir()
            .ok()
            .map(|directory| directory.join(HISTORY_BACKUP_DIR).join(HISTORY_FILE))
            .filter(|path| *path != data_dir.join(HISTORY_FILE));
        Self::from_dir_with_backup(data_dir, backup_path)
    }

    fn from_dir_with_backup(data_dir: PathBuf, backup_path: Option<PathBuf>) -> Self {
        let images_dir = data_dir.join(IMAGES_DIR);
        let link_icons_dir = data_dir.join(LINK_ICONS_DIR);
        let _ = fs::create_dir_all(&images_dir);
        let _ = fs::create_dir_all(&link_icons_dir);

        let history_path = data_dir.join(HISTORY_FILE);
        let primary_bytes = fs::read(&history_path).ok();
        let primary_items = primary_bytes
            .as_deref()
            .and_then(parse_history_items);
        if let Some(bytes) = primary_bytes.as_deref() {
            if primary_items.is_none() && !bytes.is_empty() {
                let corrupt_path =
                    data_dir.join(format!("clipboard_history.corrupt-{}.json", now_ms()));
                let _ = fs::write(&corrupt_path, bytes);
                eprintln!(
                    "clipboard history was unreadable; preserved original at {}",
                    corrupt_path.display()
                );
            }
        }

        let backup_items = backup_path
            .as_deref()
            .and_then(|path| fs::read(path).ok())
            .as_deref()
            .and_then(parse_history_items);
        let primary_count = primary_items.as_ref().map(Vec::len).unwrap_or(0);
        let backup_count = backup_items.as_ref().map(Vec::len).unwrap_or(0);
        let mut items = match (primary_items, backup_items) {
            (Some(primary), Some(backup)) => merge_history_items(primary, backup),
            (Some(primary), None) => primary,
            (None, Some(backup)) => backup,
            (None, None) => Vec::new(),
        };
        let restored_from_backup =
            backup_count > 0 && (primary_count == 0 || items.len() > primary_count);

        for item in &mut items {
            item.image_data = None;
            item.thumbnail_data = None;
            if item.content_hash.is_empty() {
                item.content_hash = hash_parts(&item.kind, item.content.as_bytes());
            }
            if item.kind == "image" {
                if let Some(original_path) = item.image_path.as_deref().map(PathBuf::from) {
                    if original_path.exists() {
                        if let Ok(metadata) = fs::metadata(&original_path) {
                            item.file_size = Some(metadata.len());
                        }

                        let thumbnail_path = thumbnail_path_for(&original_path);
                        if !thumbnail_path.exists() {
                            let _ = create_thumbnail_file(
                                &original_path,
                                &thumbnail_path,
                                THUMBNAIL_SIZE,
                            );
                        }
                        if thumbnail_path.exists() {
                            item.thumbnail_path =
                                Some(thumbnail_path.to_string_lossy().to_string());
                        }
                    }
                }

                let thumbnail_is_valid = item
                    .thumbnail_path
                    .as_deref()
                    .map(|path| Path::new(path).exists())
                    .unwrap_or(false);
                if !thumbnail_is_valid {
                    item.thumbnail_path = None;
                }
            }
        }
        items.sort_by(|left, right| right.created_at.cmp(&left.created_at));

        let store = Self {
            items,
            data_dir,
            images_dir,
            link_icons_dir,
            backup_path,
        };
        if restored_from_backup {
            if let Err(error) = store.save() {
                eprintln!("failed to restore clipboard history from backup: {error}");
            }
        } else if let Some(path) = store.backup_path.as_deref() {
            let backup_is_missing_or_smaller =
                backup_count < store.items.len() || !path.exists();
            if backup_is_missing_or_smaller && !store.items.is_empty() {
                if let Ok(serialized) = serde_json::to_vec_pretty(&store.items) {
                    if let Err(error) = atomic_write(path, &serialized) {
                        eprintln!("failed to sync clipboard history backup: {error}");
                    }
                }
            }
        }
        store
    }

    fn save(&self) -> Result<(), String> {
        fs::create_dir_all(&self.data_dir)
            .map_err(|error| format!("无法创建数据目录：{error}"))?;
        let serialized = serde_json::to_vec_pretty(&self.items)
            .map_err(|error| format!("无法序列化剪贴板历史：{error}"))?;
        atomic_write(&self.data_dir.join(HISTORY_FILE), &serialized)
            .map_err(|error| format!("无法保存剪贴板历史：{error}"))?;
        if let Some(backup_path) = self.backup_path.as_deref() {
            if let Err(error) = atomic_write(backup_path, &serialized) {
                eprintln!("failed to update clipboard history backup: {error}");
            }
        }
        Ok(())
    }

    fn remove_image_file(&self, item: &ClipboardItem) {
        for path in [
            item.image_path.as_deref(),
            item.thumbnail_path.as_deref(),
        ]
        .into_iter()
        .flatten()
        {
            let path = Path::new(path);
            if path.starts_with(&self.images_dir) {
                let _ = fs::remove_file(path);
            }
        }
    }

    fn enforce_limit(&mut self) {
        let mut overflow = Vec::new();
        while self.items.len() > HISTORY_LIMIT {
            if let Some(index) = self.items.iter().rposition(|item| !item.favorite) {
                overflow.push(self.items.remove(index));
            } else {
                break;
            }
        }
        for item in overflow {
            self.remove_image_file(&item);
        }
    }

    fn upsert(&mut self, mut incoming: ClipboardItem) {
        if let Some(position) = self
            .items
            .iter()
            .position(|item| item.content_hash == incoming.content_hash)
        {
            let existing = self.items.remove(position);
            incoming.id = existing.id;
            incoming.favorite = existing.favorite;
            incoming.favorite_name = existing.favorite_name;

            if incoming.kind == "image" {
                let existing_path_is_valid = existing
                    .image_path
                    .as_deref()
                    .map(|path| Path::new(path).exists())
                    .unwrap_or(false);

                if existing_path_is_valid {
                    if let Some(new_path) = incoming.image_path.take() {
                        let new_path_buf = PathBuf::from(&new_path);
                        if new_path_buf.starts_with(&self.images_dir)
                            && Some(new_path.as_str()) != existing.image_path.as_deref()
                        {
                            let _ = fs::remove_file(new_path_buf);
                        }
                    }
                    incoming.image_path = existing.image_path;

                    let existing_thumbnail_is_valid = existing
                        .thumbnail_path
                        .as_deref()
                        .map(|path| Path::new(path).exists())
                        .unwrap_or(false);
                    if existing_thumbnail_is_valid {
                        if let Some(new_thumbnail) = incoming.thumbnail_path.take() {
                            let new_thumbnail_buf = PathBuf::from(&new_thumbnail);
                            if new_thumbnail_buf.starts_with(&self.images_dir)
                                && Some(new_thumbnail.as_str()) != existing.thumbnail_path.as_deref()
                            {
                                let _ = fs::remove_file(new_thumbnail_buf);
                            }
                        }
                        incoming.thumbnail_path = existing.thumbnail_path;
                    }
                }
            }
        }

        self.items.insert(0, incoming);
        self.enforce_limit();
    }

    fn counts(&self) -> CategoryCounts {
        let mut counts = CategoryCounts {
            all: self.items.len() as u32,
            text: 0,
            link: 0,
            image: 0,
            document: 0,
            favorite: 0,
        };
        for item in &self.items {
            match item.kind.as_str() {
                "text" => counts.text += 1,
                "link" => counts.link += 1,
                "image" => counts.image += 1,
                "document" => counts.document += 1,
                _ => {}
            }
            if item.favorite {
                counts.favorite += 1;
            }
        }
        counts
    }

    fn clear_unfavorited(&mut self) -> u32 {
        let mut removed = Vec::new();
        self.items.retain(|item| {
            if item.favorite {
                true
            } else {
                removed.push(item.clone());
                false
            }
        });
        for item in &removed {
            self.remove_image_file(item);
        }
        removed.len() as u32
    }

    fn client_item(&self, item: &ClipboardItem) -> ClipboardItem {
        let mut copy = item.clone();
        copy.image_data = None;
        copy.thumbnail_data = if item.kind == "image" {
            item.thumbnail_path.as_deref().and_then(encode_image_file)
        } else {
            None
        };
        copy
    }

    fn page(
        &self,
        category: &str,
        query: &str,
        page: u32,
        page_size: u32,
    ) -> ClipboardPage {
        let counts = self.counts();
        let normalized_query = query.trim().to_lowercase();
        let filtered: Vec<&ClipboardItem> = self
            .items
            .iter()
            .filter(|item| {
                matches_category(item, category) && matches_query(item, &normalized_query)
            })
            .collect();

        let total = filtered.len() as u32;
        let page_size = page_size.clamp(1, MAX_PAGE_SIZE);
        let total_pages = ((total + page_size - 1) / page_size).max(1);
        let current_page = page.max(1).min(total_pages);
        let start = ((current_page - 1) * page_size) as usize;
        let items = filtered
            .into_iter()
            .skip(start)
            .take(page_size as usize)
            .map(|item| self.client_item(item))
            .collect();

        ClipboardPage {
            items,
            total,
            page: current_page,
            page_size,
            total_pages,
            counts,
        }
    }
}

fn encode_image_file(path: &str) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    Some(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
}

fn thumbnail_path_for(image_path: &Path) -> PathBuf {
    let stem = image_path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("image");
    image_path.with_file_name(format!("{stem}.thumb.png"))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn create_thumbnail_file(
    source_path: &Path,
    target_path: &Path,
    max_size: u32,
) -> Result<(), String> {
    let source = source_path
        .to_str()
        .ok_or_else(|| "图片路径无法识别".to_string())?;
    let image = RustImageData::from_path(source)
        .map_err(|error| format!("无法生成缩略图：{error}"))?;
    let thumbnail = image
        .thumbnail(max_size, max_size)
        .map_err(|error| format!("无法缩放缩略图：{error}"))?;
    let buffer = thumbnail
        .to_png()
        .map_err(|error| format!("无法编码缩略图：{error}"))?;
    fs::write(target_path, buffer.get_bytes())
        .map_err(|error| format!("无法保存缩略图：{error}"))
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn create_thumbnail_file(
    _source_path: &Path,
    _target_path: &Path,
    _max_size: u32,
) -> Result<(), String> {
    Err("移动端暂不支持生成图片缩略图".to_string())
}

fn favicon_candidates(raw: &str) -> Vec<String> {
    let Ok(parsed) = Url::parse(raw.trim()) else {
        return Vec::new();
    };
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Vec::new();
    }
    let Some(host) = parsed.host_str() else {
        return Vec::new();
    };
    let original_host = host.trim_end_matches('.').to_ascii_lowercase();
    let primary_host = original_host
        .strip_prefix("www.")
        .filter(|value| !value.is_empty())
        .unwrap_or(&original_host)
        .to_string();
    let authority = |host: &str| match parsed.port() {
        Some(port) => format!("{host}:{port}"),
        None => host.to_string(),
    };

    let mut hosts = vec![primary_host.clone()];
    if original_host != primary_host {
        hosts.push(original_host);
    }
    let schemes: &[&str] = if parsed.scheme() == "http" {
        &["https", "http"]
    } else {
        &["https"]
    };

    let mut candidates = Vec::new();
    for scheme in schemes {
        for host in &hosts {
            let candidate = format!("{scheme}://{}/favicon.ico", authority(host));
            if !candidates.contains(&candidate) {
                candidates.push(candidate);
            }
        }
    }
    candidates
}

fn decode_html_attribute(value: &str) -> String {
    value
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x2F;", "/")
        .replace("&#x2f;", "/")
}

fn html_tag_end(html: &str, start: usize) -> Option<usize> {
    let bytes = html.as_bytes();
    let mut quote = None;
    let mut index = start;
    while index < bytes.len() {
        let byte = bytes[index];
        match quote {
            Some(active) if byte == active => quote = None,
            Some(_) => {}
            None if byte == b'"' || byte == b'\'' => quote = Some(byte),
            None if byte == b'>' => return Some(index),
            None => {}
        }
        index += 1;
    }
    None
}

fn parse_html_attributes(tag: &str) -> Vec<(String, String)> {
    let bytes = tag.as_bytes();
    let mut attributes = Vec::new();
    let mut index = 5; // Skip `<link`.
    while index < bytes.len() {
        while index < bytes.len()
            && (bytes[index].is_ascii_whitespace() || bytes[index] == b'/')
        {
            index += 1;
        }
        if index >= bytes.len() || bytes[index] == b'>' {
            break;
        }

        let name_start = index;
        while index < bytes.len()
            && !bytes[index].is_ascii_whitespace()
            && bytes[index] != b'='
            && bytes[index] != b'>'
            && bytes[index] != b'/'
        {
            index += 1;
        }
        if name_start == index {
            index += 1;
            continue;
        }
        let name = tag[name_start..index].to_ascii_lowercase();
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        if index >= bytes.len() || bytes[index] != b'=' {
            attributes.push((name, String::new()));
            continue;
        }

        index += 1;
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        if index >= bytes.len() {
            attributes.push((name, String::new()));
            break;
        }
        let value = if bytes[index] == b'"' || bytes[index] == b'\'' {
            let quote = bytes[index];
            index += 1;
            let value_start = index;
            while index < bytes.len() && bytes[index] != quote {
                index += 1;
            }
            let value = &tag[value_start..index];
            if index < bytes.len() {
                index += 1;
            }
            value
        } else {
            let value_start = index;
            while index < bytes.len()
                && !bytes[index].is_ascii_whitespace()
                && bytes[index] != b'>'
            {
                index += 1;
            }
            &tag[value_start..index]
        };
        attributes.push((name, decode_html_attribute(value)));
    }
    attributes
}

fn html_icon_candidates(html: &str, base_url: &str) -> Vec<String> {
    let Ok(base) = Url::parse(base_url) else {
        return Vec::new();
    };
    let lower = html.to_ascii_lowercase();
    let mut candidates = Vec::new();
    let mut offset = 0;

    while let Some(found) = lower[offset..].find("<link") {
        let start = offset + found;
        let after_name = start + 5;
        let Some(next) = lower.as_bytes().get(after_name) else {
            break;
        };
        if !next.is_ascii_whitespace() && *next != b'>' && *next != b'/' {
            offset = after_name;
            continue;
        }
        let Some(end) = html_tag_end(html, after_name) else {
            break;
        };
        offset = end + 1;

        let attributes = parse_html_attributes(&html[start..=end]);
        let Some((_, rel)) = attributes.iter().find(|(name, _)| name == "rel") else {
            continue;
        };
        let is_icon = rel.split_ascii_whitespace().any(|token| {
            token.eq_ignore_ascii_case("icon")
                || token
                    .to_ascii_lowercase()
                    .starts_with("apple-touch-icon")
        });
        if !is_icon {
            continue;
        }
        let Some((_, href)) = attributes.iter().find(|(name, _)| name == "href") else {
            continue;
        };
        let href = href.trim();
        if href.is_empty() || href.to_ascii_lowercase().starts_with("data:") {
            continue;
        }
        let Ok(resolved) = base.join(href) else {
            continue;
        };
        if resolved.scheme() != "http" && resolved.scheme() != "https" {
            continue;
        }
        let candidate = resolved.to_string();
        if !candidates.contains(&candidate) {
            candidates.push(candidate);
            if candidates.len() >= FAVICON_ICON_CANDIDATE_LIMIT {
                break;
            }
        }
    }

    candidates
}

fn favicon_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(4))
        .timeout_read(Duration::from_secs(5))
        .timeout_write(Duration::from_secs(3))
        .user_agent(FAVICON_USER_AGENT)
        .build()
}

fn sniff_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("image/png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if bytes.starts_with(&[0, 0, 1, 0]) || bytes.starts_with(&[0, 0, 2, 0]) {
        Some("image/x-icon")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else if bytes.starts_with(b"BM") {
        Some("image/bmp")
    } else {
        let prefix = String::from_utf8_lossy(&bytes[..bytes.len().min(512)]).to_ascii_lowercase();
        if prefix.contains("<svg") {
            Some("image/svg+xml")
        } else {
            None
        }
    }
}

fn image_data_url(bytes: &[u8]) -> Option<String> {
    let mime = sniff_image_mime(bytes)?;
    Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

fn favicon_cache_path(cache_dir: &Path, candidates: &[String]) -> Option<PathBuf> {
    let primary = candidates.first()?;
    Some(cache_dir.join(format!("{}.bin", hash_parts("favicon", primary.as_bytes()))))
}

fn read_cached_favicon(path: &Path, allow_stale: bool) -> Option<String> {
    if !path.exists() {
        return None;
    }
    if !allow_stale {
        let modified = fs::metadata(path).ok()?.modified().ok()?;
        let is_fresh = modified
            .elapsed()
            .map(|age| age < FAVICON_CACHE_TTL)
            .unwrap_or(true);
        if !is_fresh {
            return None;
        }
    }
    image_data_url(&fs::read(path).ok()?)
}

fn fetch_favicon_bytes(agent: &ureq::Agent, candidates: &[String]) -> Result<Vec<u8>, String> {
    let mut last_error = "无法获取网站图标".to_string();
    for candidate in candidates {
        let response = match agent
            .get(candidate)
            .set("Accept", "image/x-icon,image/png,image/*,*/*;q=0.8")
            .call()
        {
            Ok(response) => response,
            Err(ureq::Error::Status(status, _)) => {
                last_error = format!("图标地址返回状态码 {status}");
                continue;
            }
            Err(error) => {
                last_error = format!("请求图标失败：{error}");
                continue;
            }
        };

        if !(200..300).contains(&response.status()) {
            last_error = format!("图标地址返回状态码 {}", response.status());
            continue;
        }
        if let Some(content_type) = response.header("content-type") {
            if content_type.to_ascii_lowercase().contains("text/html") {
                last_error = "图标地址返回了网页而不是图片".to_string();
                continue;
            }
        }

        let mut bytes = Vec::new();
        let read_result = response
            .into_reader()
            .take((FAVICON_MAX_BYTES + 1) as u64)
            .read_to_end(&mut bytes);
        if let Err(error) = read_result {
            last_error = format!("读取图标失败：{error}");
            continue;
        }
        if bytes.is_empty() {
            last_error = "网站没有返回 favicon".to_string();
            continue;
        }
        if bytes.len() > FAVICON_MAX_BYTES {
            last_error = "网站图标文件过大".to_string();
            continue;
        }
        if sniff_image_mime(&bytes).is_none() {
            last_error = "网站返回的内容不是可用图片".to_string();
            continue;
        }
        return Ok(bytes);
    }

    Err(last_error)
}

fn fetch_favicon_page(agent: &ureq::Agent, page_url: &str) -> Option<(String, String)> {
    let response = agent
        .get(page_url)
        .set("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8")
        .call()
        .ok()?;
    if !(200..300).contains(&response.status()) {
        return None;
    }
    if let Some(content_type) = response.header("content-type") {
        let content_type = content_type.to_ascii_lowercase();
        if !content_type.contains("html") && !content_type.contains("xhtml") {
            return None;
        }
    }

    let final_url = response.get_url().to_string();
    let mut bytes = Vec::new();
    response
        .into_reader()
        .take((FAVICON_HTML_MAX_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.is_empty() {
        return None;
    }
    Some((final_url, String::from_utf8_lossy(&bytes).into_owned()))
}

fn fetch_favicon_for_page(
    agent: &ureq::Agent,
    page_url: &str,
    candidates: &[String],
) -> Result<Vec<u8>, String> {
    let mut last_error = match fetch_favicon_bytes(agent, candidates) {
        Ok(bytes) => return Ok(bytes),
        Err(error) => error,
    };

    if let Some((final_url, html)) = fetch_favicon_page(agent, page_url) {
        let discovered: Vec<String> = html_icon_candidates(&html, &final_url)
            .into_iter()
            .filter(|candidate| !candidates.contains(candidate))
            .collect();
        if !discovered.is_empty() {
            match fetch_favicon_bytes(agent, &discovered) {
                Ok(bytes) => return Ok(bytes),
                Err(error) => last_error = error,
            }
        }
    }

    Err(last_error)
}

fn get_or_fetch_favicon(cache_dir: &Path, page_url: &str) -> Result<String, String> {
    let candidates = favicon_candidates(page_url);
    let cache_path = favicon_cache_path(cache_dir, &candidates)
        .ok_or_else(|| "这个链接没有可用的网站图标".to_string())?;

    if let Some(cached) = read_cached_favicon(&cache_path, false) {
        return Ok(cached);
    }

    let agent = favicon_agent();
    match fetch_favicon_for_page(&agent, page_url, &candidates) {
        Ok(bytes) => {
            let _ = fs::create_dir_all(cache_dir);
            if let Err(error) = fs::write(&cache_path, &bytes) {
                eprintln!("failed to cache favicon: {error}");
            }
            image_data_url(&bytes).ok_or_else(|| "网站图标格式不支持".to_string())
        }
        Err(error) => read_cached_favicon(&cache_path, true).ok_or(error),
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn read_clipboard_content(clipboard: &ClipboardContext) -> Option<CapturedClipboard> {
    if let Ok(files) = clipboard.get_files() {
        let files: Vec<String> = files
            .into_iter()
            .map(|path| path.trim().to_string())
            .filter(|path| !path.is_empty())
            .collect();
        if !files.is_empty() {
            return Some(CapturedClipboard::Files(files));
        }
    }

    if let Ok(image) = clipboard.get_image() {
        if !image.is_empty() {
            let (width, height) = image.get_size();
            if let Ok(buffer) = image.to_png() {
                let png = buffer.get_bytes().to_vec();
                if !png.is_empty() {
                    return Some(CapturedClipboard::Image {
                        png,
                        width,
                        height,
                    });
                }
            }
        }
    }

    if let Ok(text) = clipboard.get_text() {
        if !text.trim().is_empty() {
            return Some(CapturedClipboard::Text(text));
        }
    }

    None
}

fn new_item(
    kind: &str,
    content: String,
    title: Option<String>,
    content_hash: String,
    created_at: i64,
) -> ClipboardItem {
    ClipboardItem {
        id: next_id(),
        kind: kind.to_string(),
        content,
        title,
        source: DEFAULT_SOURCE.to_string(),
        created_at,
        favorite: false,
        favorite_name: None,
        image_path: None,
        thumbnail_path: None,
        image_width: None,
        image_height: None,
        file_size: None,
        file_count: None,
        content_hash,
        image_data: None,
        thumbnail_data: None,
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn capture_current_clipboard(
    clipboard: &ClipboardContext,
    state: &Arc<Mutex<AppState>>,
    app: &AppHandle,
) {
    let Some(captured) = read_clipboard_content(clipboard) else {
        return;
    };

    let mut guard = match state.lock() {
        Ok(guard) => guard,
        Err(_) => return,
    };
    if !guard.monitoring_enabled {
        return;
    }
    let created_at = now_ms();

    let save_result: Result<(), String> = match captured {
        CapturedClipboard::Files(files) => {
            let content = files.join("\n");
            let signature = hash_parts("document", content.as_bytes());
            if guard.last_signature.as_deref() == Some(signature.as_str()) {
                return;
            }

            let count = files.len() as u32;
            let first_name = file_name_from_path(&files[0]);
            let title = if files.len() == 1 {
                first_name
            } else {
                format!("{first_name} 等 {} 个文件", files.len())
            };
            let mut item = new_item("document", content, Some(title), signature.clone(), created_at);
            item.file_count = Some(count);
            guard.last_signature = Some(signature);
            guard.store.upsert(item);
            guard.store.save()
        }
        CapturedClipboard::Image { png, width, height } => {
            let signature = hash_parts("image", &png);
            if guard.last_signature.as_deref() == Some(signature.as_str()) {
                return;
            }

            let existing = guard
                .store
                .items
                .iter()
                .find(|item| item.content_hash == signature)
                .cloned();
            let reusable_image_path = existing
                .as_ref()
                .and_then(|item| item.image_path.as_ref())
                .filter(|path| Path::new(path).exists())
                .cloned();

            let (image_path, thumbnail_path) = if let Some(path) = reusable_image_path {
                let original_path = PathBuf::from(&path);
                let reusable_thumbnail = existing
                    .as_ref()
                    .and_then(|item| item.thumbnail_path.as_ref())
                    .filter(|thumbnail| Path::new(thumbnail).exists())
                    .cloned();
                let thumbnail_path = reusable_thumbnail.or_else(|| {
                    let thumbnail_path = thumbnail_path_for(&original_path);
                    create_thumbnail_file(&original_path, &thumbnail_path, THUMBNAIL_SIZE)
                        .ok()
                        .map(|_| thumbnail_path.to_string_lossy().to_string())
                });
                (path, thumbnail_path)
            } else {
                let id = existing
                    .as_ref()
                    .map(|item| item.id.clone())
                    .unwrap_or_else(next_id);
                let path = guard.store.images_dir.join(format!("{id}.png"));
                if let Err(error) = fs::write(&path, &png) {
                    eprintln!("failed to save clipboard image: {error}");
                    return;
                }
                let thumbnail_path = thumbnail_path_for(&path);
                let thumbnail_path = create_thumbnail_file(&path, &thumbnail_path, THUMBNAIL_SIZE)
                    .ok()
                    .map(|_| thumbnail_path.to_string_lossy().to_string());
                (path.to_string_lossy().to_string(), thumbnail_path)
            };

            let mut item = new_item(
                "image",
                format!("剪贴板图片 · {width} × {height}"),
                Some("剪贴板图片".to_string()),
                signature.clone(),
                created_at,
            );
            item.image_path = Some(image_path);
            item.thumbnail_path = thumbnail_path;
            item.image_width = Some(width);
            item.image_height = Some(height);
            item.file_size = Some(png.len() as u64);
            guard.last_signature = Some(signature);
            guard.store.upsert(item);
            guard.store.save()
        }
        CapturedClipboard::Text(text) => {
            let (kind, content) = classify_text(&text);
            let signature = hash_parts(kind, content.as_bytes());
            if guard.last_signature.as_deref() == Some(signature.as_str()) {
                return;
            }

            let item = new_item(kind, content, None, signature.clone(), created_at);
            guard.last_signature = Some(signature);
            guard.store.upsert(item);
            guard.store.save()
        }
    };

    if let Err(error) = save_result {
        eprintln!("failed to persist clipboard history: {error}");
        return;
    }
    drop(guard);
    let _ = app.emit(CLIPBOARD_UPDATED_EVENT, ());
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
struct ClipboardMonitor {
    clipboard: ClipboardContext,
    state: Arc<Mutex<AppState>>,
    app: AppHandle,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
impl ClipboardHandler for ClipboardMonitor {
    fn on_clipboard_change(&mut self) {
        thread::sleep(Duration::from_millis(70));
        capture_current_clipboard(&self.clipboard, &self.state, &self.app);
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn start_clipboard_watcher(app: AppHandle, state: Arc<Mutex<AppState>>) {
    let clipboard = match ClipboardContext::new() {
        Ok(clipboard) => clipboard,
        Err(error) => {
            eprintln!("failed to initialize clipboard: {error}");
            return;
        }
    };

    capture_current_clipboard(&clipboard, &state, &app);

    let monitor = ClipboardMonitor {
        clipboard,
        state,
        app,
    };
    let mut watcher = match ClipboardWatcherContext::<ClipboardMonitor>::new() {
        Ok(watcher) => watcher,
        Err(error) => {
            eprintln!("failed to start clipboard watcher: {error}");
            return;
        }
    };
    watcher.add_handler(monitor);
    watcher.start_watch();
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn write_item_to_clipboard(item: &ClipboardItem, _app: &AppHandle) -> Result<(), String> {
    let clipboard = ClipboardContext::new().map_err(|error| error.to_string())?;
    match item.kind.as_str() {
        "image" => {
            let path = item
                .image_path
                .as_deref()
                .ok_or_else(|| "这条图片记录没有可用的图片文件".to_string())?;
            let image =
                RustImageData::from_path(path).map_err(|_| "图片文件无法读取或已被移除".to_string())?;
            clipboard
                .set_image(image)
                .map_err(|error| format!("复制图片失败：{error}"))
        }
        "document" => {
            let paths: Vec<String> = item
                .content
                .lines()
                .map(str::trim)
                .filter(|path| !path.is_empty())
                .map(ToOwned::to_owned)
                .collect();
            let all_exist = !paths.is_empty() && paths.iter().all(|path| Path::new(path).exists());
            if all_exist && clipboard.set_files(paths).is_ok() {
                Ok(())
            } else {
                clipboard
                    .set_text(item.content.clone())
                    .map_err(|error| format!("复制文档失败：{error}"))
            }
        }
        _ => clipboard
            .set_text(item.content.clone())
            .map_err(|error| format!("复制失败：{error}")),
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn write_item_to_clipboard(item: &ClipboardItem, app: &AppHandle) -> Result<(), String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;

    match item.kind.as_str() {
        "image" => Err("移动端暂不支持将图片写回系统剪贴板".to_string()),
        "document" => app
            .clipboard()
            .write_text(item.content.clone())
            .map_err(|error| format!("复制失败：{error}")),
        _ => app
            .clipboard()
            .write_text(item.content.clone())
            .map_err(|error| format!("复制失败：{error}")),
    }
}

#[tauri::command]
fn get_clipboard_page(
    category: String,
    query: String,
    page: u32,
    page_size: u32,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<ClipboardPage, String> {
    let state = state.inner().clone();
    let guard = state
        .lock()
        .map_err(|_| "剪贴板历史暂时不可用".to_string())?;
    Ok(guard.store.page(&category, &query, page, page_size))
}

#[tauri::command]
fn get_image_preview(
    id: String,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<String, String> {
    let image_path = {
        let state = state.inner().clone();
        let guard = state
            .lock()
            .map_err(|_| "剪贴板历史暂时不可用".to_string())?;
        let item = guard
            .store
            .items
            .iter()
            .find(|item| item.id == id)
            .ok_or_else(|| "这条图片记录已经不存在了".to_string())?;
        if item.kind != "image" {
            return Err("这条记录不是图片".to_string());
        }
        item.image_path
            .clone()
            .ok_or_else(|| "这条图片记录没有原图文件".to_string())?
    };

    encode_image_file(&image_path).ok_or_else(|| "图片文件无法读取或已被移除".to_string())
}

#[tauri::command]
fn get_link_icon(
    url: String,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<String, String> {
    let candidates = favicon_candidates(&url);
    if candidates.is_empty() {
        return Err("仅支持 http 或 https 链接".to_string());
    }
    let cache_dir = {
        let state = state.inner().clone();
        let guard = state
            .lock()
            .map_err(|_| "剪贴板历史暂时不可用".to_string())?;
        guard.store.link_icons_dir.clone()
    };
    get_or_fetch_favicon(&cache_dir, &url)
}

#[tauri::command]
fn set_favorite(
    id: String,
    favorite: bool,
    name: Option<String>,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<ClipboardItem, String> {
    let state = state.inner().clone();
    let mut guard = state
        .lock()
        .map_err(|_| "剪贴板历史暂时不可用".to_string())?;

    let item = guard
        .store
        .items
        .iter_mut()
        .find(|item| item.id == id)
        .ok_or_else(|| "这条记录已经不存在了".to_string())?;

    item.favorite = favorite;
    item.favorite_name = if favorite {
        let trimmed = name.unwrap_or_default().trim().chars().take(40).collect::<String>();
        if trimmed.is_empty() {
            let fallback = item
                .title
                .clone()
                .unwrap_or_else(|| item.content.chars().take(18).collect::<String>());
            Some(if fallback.trim().is_empty() {
                "未命名收藏".to_string()
            } else {
                fallback
            })
        } else {
            Some(trimmed)
        }
    } else {
        None
    };

    let mut response = item.clone();
    response.image_data = None;
    guard.store.save()?;
    Ok(response)
}

#[tauri::command]
fn delete_clipboard_item(
    id: String,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<(), String> {
    let state = state.inner().clone();
    let mut guard = state
        .lock()
        .map_err(|_| "剪贴板历史暂时不可用".to_string())?;
    let Some(position) = guard.store.items.iter().position(|item| item.id == id) else {
        return Ok(());
    };
    let removed = guard.store.items.remove(position);
    guard.store.remove_image_file(&removed);
    guard.store.save()
}

#[tauri::command]
fn copy_clipboard_item(
    id: String,
    app: AppHandle,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<(), String> {
    let state = state.inner().clone();
    let (item, previous_signature) = {
        let mut guard = state
            .lock()
            .map_err(|_| "剪贴板历史暂时不可用".to_string())?;
        let item = guard
            .store
            .items
            .iter()
            .find(|item| item.id == id)
            .cloned()
            .ok_or_else(|| "这条记录已经不存在了".to_string())?;
        let previous = guard.last_signature.replace(item.content_hash.clone());
        (item, previous)
    };

    match write_item_to_clipboard(&item, &app) {
        Ok(()) => Ok(()),
        Err(error) => {
            if let Ok(mut guard) = state.lock() {
                guard.last_signature = previous_signature;
            }
            Err(error)
        }
    }
}

#[tauri::command]
fn capture_mobile_clipboard(
    app: AppHandle,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<bool, String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        use tauri_plugin_clipboard_manager::ClipboardExt;

        let text = app
            .clipboard()
            .read_text()
            .map_err(|error| format!("无法读取系统剪贴板：{error}"))?;
        if text.trim().is_empty() {
            return Ok(false);
        }

        let state = state.inner().clone();
        let mut guard = state
            .lock()
            .map_err(|_| "剪贴板历史暂时不可用".to_string())?;
        if !guard.monitoring_enabled {
            return Ok(false);
        }
        let (kind, content) = classify_text(&text);
        let signature = hash_parts(kind, content.as_bytes());
        if guard.last_signature.as_deref() == Some(signature.as_str()) {
            return Ok(false);
        }

        let item = new_item(kind, content, None, signature.clone(), now_ms());
        guard.last_signature = Some(signature);
        guard.store.upsert(item);
        guard.store.save()?;
        drop(guard);
        let _ = app.emit(CLIPBOARD_UPDATED_EVENT, ());
        Ok(true)
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let _ = (app, state);
        Err("仅移动端支持读取系统剪贴板".to_string())
    }
}

#[tauri::command]
fn set_monitoring(
    enabled: bool,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<bool, String> {
    let state = state.inner().clone();
    let mut guard = state
        .lock()
        .map_err(|_| "剪贴板历史暂时不可用".to_string())?;
    guard.monitoring_enabled = enabled;
    Ok(enabled)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
fn vault_generate_password(
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<String, String> {
    let password = vault::generate_secure_password();
    let (kind, _) = classify_text(&password);
    let signature = hash_parts(kind, password.as_bytes());
    let previous_signature = {
        let mut guard = state
            .lock()
            .map_err(|_| "剪贴板历史暂时不可用".to_string())?;
        guard.last_signature.replace(signature)
    };

    let write_result = ClipboardContext::new()
        .map_err(|error| format!("无法连接系统剪贴板：{error}"))
        .and_then(|clipboard| {
            clipboard
                .set_text(password.clone())
                .map_err(|error| format!("复制密钥到剪贴板失败：{error}"))
        });

    if let Err(error) = write_result {
        if let Ok(mut guard) = state.lock() {
            guard.last_signature = previous_signature;
        }
        return Err(error);
    }

    Ok(password)
}

#[tauri::command]
fn clear_unfavorited(state: State<'_, Arc<Mutex<AppState>>>) -> Result<u32, String> {
    let state = state.inner().clone();
    let mut guard = state
        .lock()
        .map_err(|_| "剪贴板历史暂时不可用".to_string())?;
    let removed = guard.store.clear_unfavorited();
    guard.store.save()?;
    Ok(removed)
}

#[tauri::command]
fn open_link(url: String, app: AppHandle) -> Result<(), String> {
    let target = normalized_link(&url).ok_or_else(|| "这个链接格式不太对".to_string())?;

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_url(target, None::<&str>)
            .map_err(|error| format!("无法打开链接：{error}"))
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let _ = &app;
        open_in_browser(&target)
    }
}

#[tauri::command]
fn open_document(path: String) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("文件已移动或不存在".to_string());
    }
    open_target(&path)
}

fn is_pdf_path(path: &str) -> bool {
    Path::new(path)
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.eq_ignore_ascii_case("pdf"))
        .unwrap_or(false)
}

#[tauri::command]
fn open_pdf_in_browser(path: String) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("文件已移动或不存在".to_string());
    }
    if !is_pdf_path(&path) {
        return Err("只能使用浏览器打开 PDF 文件".to_string());
    }
    let file_url =
        Url::from_file_path(&path).map_err(|_| "PDF 文件路径无法识别".to_string())?;
    open_in_browser(file_url.as_str())
}

#[cfg(target_os = "windows")]
fn registry_string_value(key: &str, value_name: Option<&str>) -> Option<String> {
    let mut command = Command::new("reg");
    command.args(["query", key]);
    match value_name {
        Some(name) => {
            command.args(["/v", name]);
        }
        None => {
            command.arg("/ve");
        }
    }
    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout.lines().find_map(|line| {
        let (index, marker_len) = line
            .find("REG_EXPAND_SZ")
            .map(|index| (index, "REG_EXPAND_SZ".len()))
            .or_else(|| {
                line.find("REG_SZ")
                    .map(|index| (index, "REG_SZ".len()))
            })?;
        let value = line[index + marker_len..].trim();
        (!value.is_empty()).then(|| value.to_string())
    })
}

#[cfg(target_os = "windows")]
fn executable_from_command(command: &str) -> Option<PathBuf> {
    let command = command.trim();
    let executable = if let Some(rest) = command.strip_prefix('"') {
        rest.split('"').next()?
    } else if let Some(index) = command.to_ascii_lowercase().find(".exe") {
        &command[..index + 4]
    } else {
        command.split_whitespace().next()?
    };
    Some(PathBuf::from(executable))
}

#[cfg(target_os = "windows")]
fn default_browser_executable() -> Option<PathBuf> {
    let prog_id = registry_string_value(
        r"HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice",
        Some("ProgId"),
    )
    .or_else(|| {
        registry_string_value(
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\UrlAssociations\https\UserChoice",
            Some("ProgId"),
        )
    })?;
    let command = registry_string_value(
        &format!(r"HKCR\{prog_id}\shell\open\command"),
        None,
    )?;
    let executable = executable_from_command(&command)?;
    executable.exists().then_some(executable)
}

fn open_in_browser(target: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        if let Some(browser) = default_browser_executable() {
            if let Ok(_) = Command::new(browser).arg(target).spawn() {
                return Ok(());
            }
        }
    }
    open_target(target)
}

fn open_target(target: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(target)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("无法打开：{error}"))
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", target])
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("无法打开：{error}"))
    }

    #[cfg(all(
        unix,
        not(any(
            target_os = "macos",
            target_os = "android",
            target_os = "ios"
        ))
    ))]
    {
        Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("无法打开：{error}"))
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = target;
        Err("移动端暂不支持打开本地文件".to_string())
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows", unix)))]
    {
        let _ = target;
        Err("当前平台暂不支持打开外部内容".to_string())
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::{
        menu::{Menu, MenuItem},
        tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    };

    let show_item = MenuItem::with_id(app, "show", "打开莓用良品", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &quit_item])?;
    // macOS renders a template mask; Windows/Linux keep the colored brand icon.
    #[cfg(target_os = "macos")]
    let tray_icon =
        tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon-macos.png"))?;
    #[cfg(not(target_os = "macos"))]
    let tray_icon =
        tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon-windows.png"))?;

    TrayIconBuilder::with_id("main-tray")
        .icon_templated(tray_icon)
        .tooltip("莓用良品 · uselessTools")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .manage(vault::VaultState::default());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_global_shortcut::Builder::new().build());
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let builder = builder
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init());

    let builder = builder.setup(|app| {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

            if let Err(error) = app.global_shortcut().on_shortcut(
                "CommandOrControl+Shift+V",
                |app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        show_main_window(app);
                    }
                },
            ) {
                eprintln!("failed to register global shortcut: {error}");
            }
        }

        let store = HistoryStore::load(app.handle());
        let state = Arc::new(Mutex::new(AppState {
            store,
            last_signature: None,
            monitoring_enabled: true,
        }));
        app.manage(state.clone());

        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            setup_tray(app)?;
            let app_handle = app.handle().clone();
            thread::spawn(move || start_clipboard_watcher(app_handle, state));
        }
        Ok(())
    });

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.on_window_event(|window, event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            let _ = window.hide();
            api.prevent_close();
        }
    });

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.invoke_handler(tauri::generate_handler![
            get_clipboard_page,
            get_image_preview,
            get_link_icon,
            set_favorite,
            delete_clipboard_item,
            copy_clipboard_item,
            set_monitoring,
            clear_unfavorited,
            open_link,
            open_document,
            open_pdf_in_browser,
            capture_mobile_clipboard,
            vault::vault_inspect_source,
            vault::vault_inspect_covers,
            vault::vault_generate_demo_covers,
            vault::vault_hide_payload,
            vault::vault_scan_shards,
            vault::vault_inspect_shards,
            vault::vault_export_session,
            vault::vault_open_path,
            vault_generate_password
        ]);

    #[cfg(any(target_os = "android", target_os = "ios"))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        get_clipboard_page,
        get_image_preview,
        get_link_icon,
        set_favorite,
        delete_clipboard_item,
        copy_clipboard_item,
        set_monitoring,
        clear_unfavorited,
        open_link,
        open_document,
        open_pdf_in_browser,
        capture_mobile_clipboard
    ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("failed to build 莓用良品");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen {
            has_visible_windows,
            ..
        } = event
        {
            if !has_visible_windows {
                show_main_window(app_handle);
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_item(id: &str, kind: &str, content: &str, favorite: bool) -> ClipboardItem {
        ClipboardItem {
            id: id.to_string(),
            kind: kind.to_string(),
            content: content.to_string(),
            title: None,
            source: DEFAULT_SOURCE.to_string(),
            created_at: 1,
            favorite,
            favorite_name: favorite.then(|| "我的收藏".to_string()),
            image_path: None,
            thumbnail_path: None,
            image_width: None,
            image_height: None,
            file_size: None,
            file_count: None,
            content_hash: hash_parts(kind, content.as_bytes()),
            image_data: None,
            thumbnail_data: None,
        }
    }

    fn temp_store(items: Vec<ClipboardItem>) -> HistoryStore {
        let data_dir = std::env::temp_dir().join(format!(
            "useless-tools-test-{}-{}",
            std::process::id(),
            next_id()
        ));
        let images_dir = data_dir.join(IMAGES_DIR);
        let link_icons_dir = data_dir.join(LINK_ICONS_DIR);
        fs::create_dir_all(&images_dir).expect("create temp images dir");
        fs::create_dir_all(&link_icons_dir).expect("create temp favicon dir");
        HistoryStore {
            items,
            data_dir,
            images_dir,
            link_icons_dir,
            backup_path: None,
        }
    }

    #[test]
    fn recognizes_supported_links_only() {
        assert_eq!(
            normalized_link("https://example.com/a?b=1").as_deref(),
            Some("https://example.com/a?b=1")
        );
        assert_eq!(
            normalized_link("www.example.com/path").as_deref(),
            Some("https://www.example.com/path")
        );
        assert!(normalized_link("example.com").is_none());
        assert!(normalized_link("https://example.com/a b").is_none());
        assert!(normalized_link("javascript:alert(1)").is_none());
    }

    #[test]
    fn classifies_links_and_plain_text() {
        assert_eq!(classify_text("  https://tauri.app  ").0, "link");
        assert_eq!(classify_text("  没什么大用  ").0, "text");
        assert_eq!(classify_text("第一行\n第二行").0, "text");
    }

    #[test]
    fn filters_categories_queries_and_pages() {
        let items = vec![
            test_item("1", "text", "hello clipboard", false),
            test_item("2", "link", "https://tauri.app", true),
            test_item("3", "image", "剪贴板图片 · 100 × 100", false),
            test_item("4", "document", "/Users/demo/spec.pdf", true),
            test_item("5", "text", "another note", false),
        ];
        let store = temp_store(items);

        let all = store.page("all", "", 1, 2);
        assert_eq!(all.total, 5);
        assert_eq!(all.total_pages, 3);
        assert_eq!(all.items.len(), 2);
        assert_eq!(all.counts.text, 2);
        assert_eq!(all.counts.favorite, 2);

        let favorites = store.page("favorite", "", 1, 10);
        assert_eq!(favorites.total, 2);
        assert!(favorites.items.iter().all(|item| item.favorite));

        let links = store.page("all", "TAURI", 1, 6);
        assert_eq!(links.total, 1);
        assert_eq!(links.items[0].id, "2");

        let clamped = store.page("text", "", 99, 1);
        assert_eq!(clamped.page, 2);
        assert_eq!(clamped.total_pages, 2);
        assert_eq!(clamped.items[0].id, "5");

        let _ = fs::remove_dir_all(store.data_dir);
    }

    #[test]
    fn upsert_moves_duplicate_to_top_and_keeps_favorite() {
        let existing = ClipboardItem {
            favorite: true,
            favorite_name: Some("常用命令".to_string()),
            ..test_item("old", "text", "pnpm tauri dev", false)
        };
        let mut store = temp_store(vec![
            test_item("newer", "text", "other", false),
            existing,
        ]);
        let incoming = test_item("incoming", "text", "pnpm tauri dev", false);
        store.upsert(incoming);

        assert_eq!(store.items.len(), 2);
        assert_eq!(store.items[0].id, "old");
        assert_eq!(store.items[0].favorite_name.as_deref(), Some("常用命令"));
        let _ = fs::remove_dir_all(store.data_dir);
    }

    #[test]
    fn clear_unfavorited_keeps_favorites() {
        let mut store = temp_store(vec![
            test_item("1", "text", "keep", true),
            test_item("2", "text", "remove", false),
            test_item("3", "link", "https://example.com", true),
            test_item("4", "image", "image", false),
        ]);
        let removed = store.clear_unfavorited();
        assert_eq!(removed, 2);
        assert_eq!(store.items.len(), 2);
        assert!(store.items.iter().all(|item| item.favorite));
        let _ = fs::remove_dir_all(store.data_dir);
    }

    #[test]
    fn favicon_urls_use_domain_root() {
        assert_eq!(
            favicon_candidates("https://opencode.ai/docs/start?q=1"),
            vec!["https://opencode.ai/favicon.ico".to_string()]
        );
        assert_eq!(
            favicon_candidates("http://example.com:8080/page"),
            vec![
                "https://example.com:8080/favicon.ico".to_string(),
                "http://example.com:8080/favicon.ico".to_string()
            ]
        );
        assert!(favicon_candidates("javascript:alert(1)").is_empty());
        assert!(favicon_candidates("not a link").is_empty());
        assert_eq!(
            favicon_candidates("https://www.opencode.ai/console/usage"),
            vec![
                "https://opencode.ai/favicon.ico".to_string(),
                "https://www.opencode.ai/favicon.ico".to_string()
            ]
        );
    }

    #[test]
    fn discovers_declared_icons_from_page_html() {
        let html = r#"
            <html><head>
              <link rel="preload" as="image" href="/hero.png">
              <link rel="icon" type="image/svg+xml" href="/assets/logo.svg?v=2&amp;theme=light">
              <link rel="shortcut icon" href='/favicon-32.png'>
              <link rel="mask-icon" href="/mask.svg">
              <link rel="apple-touch-icon" href="https://cdn.example.com/touch.png">
              <LINK REL="icon" HREF="data:image/png;base64,AAAA">
              <link rel="stylesheet" href="/site.css">
            </head></html>
        "#;
        assert_eq!(
            html_icon_candidates(html, "https://www.example.com/docs/start?q=1"),
            vec![
                "https://www.example.com/assets/logo.svg?v=2&theme=light".to_string(),
                "https://www.example.com/favicon-32.png".to_string(),
                "https://cdn.example.com/touch.png".to_string()
            ]
        );
        assert!(
            html_icon_candidates("<html><head></head></html>", "https://example.com").is_empty()
        );
    }

    #[test]
    fn sniffs_common_favicon_formats() {
        assert_eq!(
            sniff_image_mime(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]),
            Some("image/png")
        );
        assert_eq!(sniff_image_mime(&[0, 0, 1, 0, 1, 0]), Some("image/x-icon"));
        assert_eq!(sniff_image_mime(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(
            sniff_image_mime(b"<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>"),
            Some("image/svg+xml")
        );
        assert_eq!(sniff_image_mime(b"<html><body>Not an icon</body></html>"), None);
    }

    #[test]
    fn cached_favicon_is_reused_without_network() {
        let store = temp_store(Vec::new());
        let candidates = favicon_candidates("https://opencode.ai/docs");
        let cache_path =
            favicon_cache_path(&store.link_icons_dir, &candidates).expect("cache path");
        let png_header = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];
        fs::write(&cache_path, png_header).expect("write cache fixture");

        let data_url = get_or_fetch_favicon(&store.link_icons_dir, "https://opencode.ai/docs")
            .expect("cached favicon");
        assert!(data_url.starts_with("data:image/png;base64,"));
        let _ = fs::remove_dir_all(store.data_dir);
    }

    #[test]
    fn list_items_use_thumbnail_while_original_stays_separate() {
        let mut item = test_item("img", "image", "剪贴板图片", false);
        let mut store = temp_store(vec![item.clone()]);
        let original_path = store.images_dir.join("img.png");
        let thumbnail_path = thumbnail_path_for(&original_path);
        fs::write(&original_path, b"original-image-bytes").expect("write original");
        fs::write(&thumbnail_path, b"thumbnail-bytes").expect("write thumbnail");
        item.image_path = Some(original_path.to_string_lossy().to_string());
        item.thumbnail_path = Some(thumbnail_path.to_string_lossy().to_string());
        store.items = vec![item];

        let page = store.page("all", "", 1, 6);
        let client_item = &page.items[0];
        assert!(client_item.image_data.is_none());
        assert!(client_item
            .thumbnail_data
            .as_deref()
            .unwrap_or_default()
            .starts_with("data:image/png;base64,"));
        let _ = fs::remove_dir_all(store.data_dir);
    }

    #[test]
    fn creates_bounded_thumbnail_from_real_png() {
        let store = temp_store(Vec::new());
        let source_path =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("icons/64x64.png");
        let target_path = store.images_dir.join("sample.thumb.png");
        create_thumbnail_file(&source_path, &target_path, 32).expect("create thumbnail");

        let thumbnail =
            RustImageData::from_path(target_path.to_str().expect("thumbnail path"))
                .expect("read thumbnail");
        let (width, height) = thumbnail.get_size();
        assert!(width > 0 && height > 0);
        assert!(width <= 32 && height <= 32);
        let _ = fs::remove_dir_all(store.data_dir);
    }

    #[test]
    #[ignore = "requires network access"]
    fn fetches_and_caches_opencode_favicon() {
        let store = temp_store(Vec::new());
        let candidates = favicon_candidates("https://opencode.ai/docs");
        let first = get_or_fetch_favicon(&store.link_icons_dir, "https://opencode.ai/docs")
            .expect("fetch favicon");
        assert!(first.starts_with("data:image/"));

        let cache_path =
            favicon_cache_path(&store.link_icons_dir, &candidates).expect("cache path");
        assert!(cache_path.exists());

        let second = get_or_fetch_favicon(&store.link_icons_dir, "https://opencode.ai/docs")
            .expect("cached favicon");
        assert_eq!(first, second);
        let _ = fs::remove_dir_all(store.data_dir);
    }

    #[test]
    fn restores_history_from_backup_after_update_reset() {
        let store = temp_store(Vec::new());
        let history_path = store.data_dir.join(HISTORY_FILE);
        let backup_path = store.data_dir.join("backup-check").join(HISTORY_FILE);
        let old_item = ClipboardItem {
            favorite: true,
            favorite_name: Some("旧收藏".to_string()),
            ..test_item("old", "text", "更新前的历史", false)
        };
        let new_item = test_item("new", "link", "https://opencode.ai/docs", false);

        fs::write(
            &history_path,
            serde_json::to_vec_pretty(&vec![new_item.clone()]).expect("serialize primary"),
        )
        .expect("write reset primary");
        atomic_write(
            &backup_path,
            &serde_json::to_vec_pretty(&vec![old_item.clone()]).expect("serialize backup"),
        )
        .expect("write backup");

        let recovered =
            HistoryStore::from_dir_with_backup(store.data_dir.clone(), Some(backup_path.clone()));
        assert_eq!(recovered.items.len(), 2);
        assert!(recovered.items.iter().any(|item| item.id == "old" && item.favorite));
        assert!(recovered.items.iter().any(|item| item.id == "new"));

        let restored_primary: Vec<ClipboardItem> =
            serde_json::from_slice(&fs::read(&history_path).expect("read restored primary"))
                .expect("parse restored primary");
        let mirrored_backup: Vec<ClipboardItem> =
            serde_json::from_slice(&fs::read(&backup_path).expect("read mirrored backup"))
                .expect("parse mirrored backup");
        assert_eq!(restored_primary.len(), 2);
        assert_eq!(mirrored_backup.len(), 2);
        assert!(!history_path.with_file_name("clipboard_history.json.tmp").exists());
        let _ = fs::remove_dir_all(store.data_dir);
    }

    #[test]
    fn recovers_from_unreadable_history_and_preserves_corrupt_copy() {
        let store = temp_store(Vec::new());
        let history_path = store.data_dir.join(HISTORY_FILE);
        let backup_path = store.data_dir.join("backup-check").join(HISTORY_FILE);
        let old_item = test_item("old", "text", "可恢复的历史", false);
        fs::write(&history_path, b"{ not valid history").expect("write corrupt history");
        atomic_write(
            &backup_path,
            &serde_json::to_vec_pretty(&vec![old_item]).expect("serialize backup"),
        )
        .expect("write backup");

        let recovered =
            HistoryStore::from_dir_with_backup(store.data_dir.clone(), Some(backup_path));
        assert_eq!(recovered.items.len(), 1);
        assert_eq!(recovered.items[0].content, "可恢复的历史");
        let corrupt_copies = fs::read_dir(&store.data_dir)
            .expect("read data dir")
            .filter_map(Result::ok)
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("clipboard_history.corrupt-")
            })
            .count();
        assert_eq!(corrupt_copies, 1);
        let restored = parse_history_items(&fs::read(&history_path).expect("read restored"))
            .expect("restored history is valid");
        assert_eq!(restored.len(), 1);
        let _ = fs::remove_dir_all(store.data_dir);
    }

    #[test]
    fn parser_recovers_valid_items_and_skips_bad_entries() {
        let first = serde_json::to_value(test_item("a", "text", "保留这条", false)).unwrap();
        let second = serde_json::to_value(test_item("b", "link", "https://example.com", false)).unwrap();
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend(
            serde_json::to_vec(&serde_json::json!([first, { "id": "broken" }, second])).unwrap(),
        );
        let parsed = parse_history_items(&bytes).expect("parse partial recovery");
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].content, "保留这条");
        assert_eq!(parsed[1].content, "https://example.com");
    }

    #[test]
    fn recognizes_pdf_document_paths() {
        assert!(is_pdf_path(r"D:\Documents\年度报告.pdf"));
        assert!(is_pdf_path("/Users/demo/SPEC.PDF"));
        assert!(!is_pdf_path(r"D:\Documents\年度报告.docx"));
        assert!(!is_pdf_path(r"D:\Documents\pdf"));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn parses_browser_paths_from_registry_commands() {
        assert_eq!(
            executable_from_command(
                r#""C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --single-argument %1"#
            ),
            Some(PathBuf::from(
                r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
            ))
        );
        assert_eq!(
            executable_from_command(r"C:\Program Files\Browser\browser.exe --open %1"),
            Some(PathBuf::from(r"C:\Program Files\Browser\browser.exe"))
        );
    }
}
