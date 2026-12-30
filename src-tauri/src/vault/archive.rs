use std::fs;
use std::io::{self, Cursor};
use std::path::{Path, PathBuf};

use anyhow::{bail, ensure, Context, Result};
use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};
use zip::read::ZipArchive;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::vault::models::EntryPreview;

pub const MAX_INPUT_BYTES: u64 = 512 * 1024 * 1024;
pub const MAX_EXTRACT_UNCOMPRESSED_BYTES: u64 = 2 * 1024 * 1024 * 1024;
pub const MAX_ZIP_ENTRIES: usize = 100_000;
pub const PREVIEW_LIMIT: usize = 400;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArchiveComment {
    app: String,
    version: u8,
    root_name: String,
    skipped_symlinks: u64,
}

#[derive(Debug)]
pub struct ArchiveBuild {
    pub bytes: Vec<u8>,
    pub root_name: String,
    pub source_size: u64,
    pub uncompressed_size: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub skipped_symlinks: u64,
}

#[derive(Debug)]
pub struct ArchiveInspection {
    pub root_name: String,
    pub uncompressed_size: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub skipped_symlinks: u64,
    pub entries: Vec<EntryPreview>,
    pub truncated: bool,
}

#[derive(Debug)]
pub struct ExtractSummary {
    pub extracted_files: u64,
    pub extracted_dirs: u64,
    pub uncompressed_size: u64,
}

struct PendingFile {
    full_path: PathBuf,
    zip_name: String,
    size: u64,
    unix_mode: u32,
}

struct PendingDir {
    zip_name: String,
}

pub fn clean_component(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| *c != '/' && *c != '\\' && *c != '\0' && !c.is_control())
        .collect();
    if cleaned.trim().is_empty() || cleaned == "." || cleaned == ".." {
        "bundle".to_string()
    } else {
        cleaned.chars().take(120).collect()
    }
}

fn zip_path(root: &str, relative: &Path) -> String {
    let rel = relative.to_string_lossy().replace('\\', "/");
    format!("{root}/{rel}")
}

#[cfg(unix)]
fn mode_for(path: &Path, is_dir: bool) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path)
        .map(|m| m.permissions().mode() & 0o777)
        .unwrap_or(if is_dir { 0o755 } else { 0o644 })
}

#[cfg(not(unix))]
fn mode_for(_path: &Path, is_dir: bool) -> u32 {
    if is_dir {
        0o755
    } else {
        0o644
    }
}

pub fn build_archive(
    source_path: &str,
    respect_gitignore: bool,
    include_git: bool,
) -> Result<ArchiveBuild> {
    let source = Path::new(source_path);
    ensure!(source.exists(), "要藏入的文件或文件夹不存在");
    let meta = fs::metadata(source).context("无法读取源路径信息")?;
    ensure!(
        meta.is_file() || meta.is_dir(),
        "源路径必须是普通文件或文件夹"
    );

    let raw_name = source
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "bundle".to_string());
    let root_name = clean_component(&raw_name);
    let mut files: Vec<PendingFile> = Vec::new();
    let mut dirs: Vec<PendingDir> = Vec::new();
    let mut source_size = 0u64;
    let mut uncompressed_size = 0u64;
    let mut skipped_symlinks = 0u64;

    if meta.is_file() {
        source_size = meta.len();
        uncompressed_size = meta.len();
        ensure!(
            uncompressed_size <= MAX_INPUT_BYTES,
            "单个文件超过 512 MiB 本地处理上限"
        );
        files.push(PendingFile {
            full_path: source.to_path_buf(),
            zip_name: root_name.clone(),
            size: meta.len(),
            unix_mode: mode_for(source, false),
        });
    } else {
        let mut builder = WalkBuilder::new(source);
        builder
            .hidden(false)
            .follow_links(false)
            .git_ignore(respect_gitignore)
            .git_global(respect_gitignore)
            .git_exclude(respect_gitignore)
            .parents(respect_gitignore)
            .require_git(false);
        if !include_git {
            builder.filter_entry(|entry| entry.file_name() != ".git");
        }

        for entry in builder.build() {
            let entry = entry.with_context(|| format!("遍历目录失败: {}", source.display()))?;
            if entry.path() == source {
                continue;
            }
            let relative = entry
                .path()
                .strip_prefix(source)
                .context("计算相对路径失败")?;
            let file_type = entry.file_type().context("无法读取文件类型")?;
            if file_type.is_symlink() {
                skipped_symlinks += 1;
                continue;
            }
            if file_type.is_dir() {
                dirs.push(PendingDir {
                    zip_name: format!("{}/", zip_path(&root_name, relative)),
                });
            } else if file_type.is_file() {
                let len = entry.metadata()?.len();
                source_size = source_size.saturating_add(len);
                uncompressed_size = uncompressed_size.saturating_add(len);
                ensure!(
                    uncompressed_size <= MAX_INPUT_BYTES,
                    "文件夹原始内容超过 512 MiB 本地处理上限；请先用 .gitignore 排除构建产物或拆分目录"
                );
                ensure!(
                    files.len() + dirs.len() < MAX_ZIP_ENTRIES,
                    "文件条目超过 100,000 上限"
                );
                files.push(PendingFile {
                    full_path: entry.path().to_path_buf(),
                    zip_name: zip_path(&root_name, relative),
                    size: len,
                    unix_mode: mode_for(entry.path(), false),
                });
            }
        }
        files.sort_by(|a, b| a.zip_name.cmp(&b.zip_name));
        dirs.sort_by(|a, b| a.zip_name.cmp(&b.zip_name));
    }

    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    writer.set_comment(serde_json::to_string(&ArchiveComment {
        app: "pixel-vault".to_string(),
        version: 1,
        root_name: root_name.clone(),
        skipped_symlinks,
    })?);

    let dir_count = dirs.len() as u64;
    for dir in dirs {
        writer
            .add_directory(
                dir.zip_name,
                SimpleFileOptions::default()
                    .compression_method(CompressionMethod::Stored)
                    .unix_permissions(0o755),
            )
            .context("写入 ZIP 目录条目失败")?;
    }

    for item in &files {
        ensure!(
            item.size <= MAX_INPUT_BYTES,
            "文件过大: {}",
            item.full_path.display()
        );
        writer
            .start_file(
                item.zip_name.as_str(),
                SimpleFileOptions::default()
                    .compression_method(CompressionMethod::Deflated)
                    .unix_permissions(item.unix_mode),
            )
            .context("创建 ZIP 文件条目失败")?;
        let mut input = fs::File::open(&item.full_path)
            .with_context(|| format!("无法打开文件: {}", item.full_path.display()))?;
        io::copy(&mut input, &mut writer)
            .with_context(|| format!("压缩文件失败: {}", item.full_path.display()))?;
    }

    let cursor = writer.finish().context("完成 ZIP 压缩失败")?;
    Ok(ArchiveBuild {
        bytes: cursor.into_inner(),
        root_name,
        source_size,
        uncompressed_size,
        file_count: files.len() as u64,
        dir_count,
        skipped_symlinks,
    })
}

pub fn inspect_archive(bytes: &[u8]) -> Result<ArchiveInspection> {
    let mut zip = ZipArchive::new(Cursor::new(bytes)).context("解密结果不是有效的 ZIP 归档")?;
    ensure!(zip.len() <= MAX_ZIP_ENTRIES, "归档内条目数量异常");

    let comment: Option<ArchiveComment> = serde_json::from_slice(zip.comment()).ok();
    let mut entries = Vec::new();
    let mut uncompressed_size = 0u64;
    let mut file_count = 0u64;
    let mut dir_count = 0u64;

    for i in 0..zip.len() {
        let file = zip.by_index(i).context("读取 ZIP 条目失败")?;
        let enclosed = file
            .enclosed_name()
            .ok_or_else(|| anyhow::anyhow!("归档包含不安全的文件路径: {}", file.name()))?;
        ensure!(
            !file.is_symlink(),
            "归档包含符号链接，已出于安全考虑拒绝解压"
        );
        uncompressed_size = uncompressed_size.saturating_add(file.size());
        ensure!(
            uncompressed_size <= MAX_EXTRACT_UNCOMPRESSED_BYTES,
            "解压后的预计大小超过 2 GiB 安全上限"
        );
        let is_dir = file.name().ends_with('/');
        if is_dir {
            dir_count += 1;
        } else {
            file_count += 1;
        }
        if entries.len() < PREVIEW_LIMIT {
            entries.push(EntryPreview {
                path: enclosed.to_string_lossy().replace('\\', "/"),
                size: file.size(),
                is_dir,
            });
        }
    }

    let root_name = comment
        .as_ref()
        .map(|c| c.root_name.clone())
        .or_else(|| {
            entries
                .first()
                .and_then(|e| e.path.split('/').next().map(str::to_string))
        })
        .unwrap_or_else(|| "extracted".to_string());
    let skipped_symlinks = comment.as_ref().map(|c| c.skipped_symlinks).unwrap_or(0);

    Ok(ArchiveInspection {
        root_name,
        uncompressed_size,
        file_count,
        dir_count,
        skipped_symlinks,
        truncated: file_count + dir_count > entries.len() as u64,
        entries,
    })
}

pub fn extract_archive(
    bytes: &[u8],
    destination: &Path,
    overwrite: bool,
) -> Result<ExtractSummary> {
    ensure!(
        destination.is_dir(),
        "导出目标文件夹不存在或不是文件夹: {}",
        destination.display()
    );
    let mut zip = ZipArchive::new(Cursor::new(bytes)).context("打开 ZIP 归档失败")?;
    ensure!(zip.len() <= MAX_ZIP_ENTRIES, "归档内条目数量异常");

    struct Plan {
        index: usize,
        target: PathBuf,
        is_dir: bool,
        mode: Option<u32>,
    }

    let mut plans = Vec::with_capacity(zip.len());
    let mut total_size = 0u64;
    let mut conflicts = Vec::new();

    for i in 0..zip.len() {
        let file = zip.by_index(i)?;
        ensure!(!file.is_symlink(), "归档包含符号链接，拒绝解压");
        let relative = file
            .enclosed_name()
            .ok_or_else(|| anyhow::anyhow!("发现 Zip Slip 危险路径: {}", file.name()))?;
        ensure!(!relative.as_os_str().is_empty(), "归档包含空路径");
        let target = destination.join(&relative);
        let is_dir = file.name().ends_with('/');
        let size = file.size();
        total_size = total_size.saturating_add(size);
        ensure!(
            total_size <= MAX_EXTRACT_UNCOMPRESSED_BYTES,
            "解压大小超过 2 GiB 安全上限"
        );

        ensure_no_symlink_ancestors(destination, &relative)?;
        if let Ok(existing) = fs::symlink_metadata(&target) {
            let bad_dir = is_dir && !existing.is_dir();
            let bad_file = !is_dir && (!overwrite || existing.is_dir());
            if bad_dir || bad_file {
                conflicts.push(relative.to_string_lossy().replace('\\', "/"));
            }
        }
        plans.push(Plan {
            index: i,
            target,
            is_dir,
            mode: file.unix_mode(),
        });
    }

    if !conflicts.is_empty() {
        let preview = conflicts
            .iter()
            .take(5)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n  ");
        bail!(
            "目标位置已存在同名项目（未开启覆盖，未写入任何文件）：\n  {preview}{}\n\n可在导出前勾选“允许覆盖同名文件”，或换一个空文件夹。",
            if conflicts.len() > 5 {
                format!("\n  …另有 {} 项", conflicts.len() - 5)
            } else {
                String::new()
            }
        );
    }

    let mut extracted_files = 0u64;
    let mut extracted_dirs = 0u64;
    for plan in plans {
        if plan.is_dir {
            fs::create_dir_all(&plan.target)?;
            apply_permissions(&plan.target, plan.mode, true);
            extracted_dirs += 1;
        } else {
            if let Some(parent) = plan.target.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut src = zip.by_index(plan.index)?;
            let mut out = fs::File::create(&plan.target)
                .with_context(|| format!("无法创建文件: {}", plan.target.display()))?;
            io::copy(&mut src, &mut out)
                .with_context(|| format!("解压写入失败: {}", plan.target.display()))?;
            drop(out);
            apply_permissions(&plan.target, plan.mode, false);
            extracted_files += 1;
        }
    }
    Ok(ExtractSummary {
        extracted_files,
        extracted_dirs,
        uncompressed_size: total_size,
    })
}

fn ensure_no_symlink_ancestors(destination: &Path, relative: &Path) -> Result<()> {
    let mut current = destination.to_path_buf();
    if let Some(parent) = relative.parent() {
        for component in parent.components() {
            current.push(component.as_os_str());
            if let Ok(meta) = fs::symlink_metadata(&current) {
                ensure!(
                    !meta.file_type().is_symlink(),
                    "目标目录包含符号链接，已拒绝写入: {}",
                    current.display()
                );
            }
        }
    }
    Ok(())
}

#[cfg(unix)]
fn apply_permissions(path: &Path, mode: Option<u32>, _is_dir: bool) {
    use std::os::unix::fs::PermissionsExt;
    if let Some(mode) = mode {
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode & 0o777));
    }
}

#[cfg(not(unix))]
fn apply_permissions(_path: &Path, _mode: Option<u32>, _is_dir: bool) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repository_archive_respects_ignore_rules_and_safe_extraction() {
        let tmp = tempfile::tempdir().unwrap();
        let repo = tmp.path().join("demo-repo");
        fs::create_dir_all(repo.join("src")).unwrap();
        fs::create_dir_all(repo.join(".git")).unwrap();
        fs::create_dir_all(repo.join("build")).unwrap();
        fs::write(repo.join(".gitignore"), "ignored.log\nbuild/\n").unwrap();
        fs::write(repo.join("ignored.log"), b"do not include").unwrap();
        fs::write(repo.join("build/output.js"), b"bundle").unwrap();
        fs::write(repo.join(".git/config"), b"[core]").unwrap();
        fs::write(
            repo.join("src/main.rs"),
            b"fn main() { println!(\"hi\"); }\n",
        )
        .unwrap();
        fs::write(repo.join(".env.example"), b"KEY=value").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            symlink(repo.join("src/main.rs"), repo.join("link.rs")).unwrap();
        }

        let built = build_archive(repo.to_str().unwrap(), true, false).unwrap();
        assert_eq!(built.file_count, 3); // .gitignore, src/main.rs, .env.example
        assert_eq!(built.skipped_symlinks, if cfg!(unix) { 1 } else { 0 });
        let inspected = inspect_archive(&built.bytes).unwrap();
        assert_eq!(inspected.root_name, "demo-repo");
        assert!(inspected
            .entries
            .iter()
            .any(|e| e.path == "demo-repo/src/main.rs"));
        assert!(!inspected
            .entries
            .iter()
            .any(|e| e.path.contains("ignored.log")));
        assert!(!inspected
            .entries
            .iter()
            .any(|e| e.path.contains(".git/config")));

        let out = tmp.path().join("out");
        fs::create_dir(&out).unwrap();
        let summary = extract_archive(&built.bytes, &out, false).unwrap();
        assert_eq!(summary.extracted_files, 3);
        assert_eq!(
            fs::read(out.join("demo-repo/src/main.rs")).unwrap(),
            fs::read(repo.join("src/main.rs")).unwrap()
        );
        assert!(extract_archive(&built.bytes, &out, false).is_err());
        assert!(extract_archive(&built.bytes, &out, true).is_ok());
    }

    fn crc32(data: &[u8]) -> u32 {
        let mut crc = 0xffff_ffffu32;
        for byte in data {
            crc ^= *byte as u32;
            for _ in 0..8 {
                crc = if crc & 1 != 0 {
                    (crc >> 1) ^ 0xedb8_8320
                } else {
                    crc >> 1
                };
            }
        }
        !crc
    }

    fn push16(out: &mut Vec<u8>, value: u16) {
        out.extend_from_slice(&value.to_le_bytes());
    }
    fn push32(out: &mut Vec<u8>, value: u32) {
        out.extend_from_slice(&value.to_le_bytes());
    }

    fn single_entry_zip(name: &str, data: &[u8]) -> Vec<u8> {
        let crc = crc32(data);
        let mut out = Vec::new();
        push32(&mut out, 0x0403_4b50);
        push16(&mut out, 20);
        push16(&mut out, 0x800);
        push16(&mut out, 0);
        push16(&mut out, 0);
        push16(&mut out, 0);
        push32(&mut out, crc);
        push32(&mut out, data.len() as u32);
        push32(&mut out, data.len() as u32);
        push16(&mut out, name.len() as u16);
        push16(&mut out, 0);
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(data);
        let central_offset = out.len() as u32;
        push32(&mut out, 0x0201_4b50);
        push16(&mut out, 20);
        push16(&mut out, 20);
        push16(&mut out, 0x800);
        push16(&mut out, 0);
        push16(&mut out, 0);
        push16(&mut out, 0);
        push32(&mut out, crc);
        push32(&mut out, data.len() as u32);
        push32(&mut out, data.len() as u32);
        push16(&mut out, name.len() as u16);
        push16(&mut out, 0);
        push16(&mut out, 0);
        push16(&mut out, 0);
        push16(&mut out, 0);
        push32(&mut out, 0);
        push32(&mut out, 0);
        out.extend_from_slice(name.as_bytes());
        let central_size = out.len() as u32 - central_offset;
        push32(&mut out, 0x0605_4b50);
        push16(&mut out, 0);
        push16(&mut out, 0);
        push16(&mut out, 1);
        push16(&mut out, 1);
        push32(&mut out, central_size);
        push32(&mut out, central_offset);
        push16(&mut out, 0);
        out
    }

    #[test]
    fn zip_slip_entries_are_rejected_before_writing() {
        let tmp = tempfile::tempdir().unwrap();
        let out = tmp.path().join("out");
        fs::create_dir(&out).unwrap();
        let zip = single_entry_zip("../escape.txt", b"nope");
        assert!(inspect_archive(&zip).is_err());
        assert!(extract_archive(&zip, &out, true).is_err());
        assert!(!tmp.path().join("escape.txt").exists());
    }
}
