use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::time::Instant;

use anyhow::{bail, ensure, Context, Result};
use base64::Engine;
use ignore::WalkBuilder;
use image::{DynamicImage, ImageFormat, RgbaImage};
use sha2::{Digest, Sha256};

use crate::vault::archive::{
    build_archive, clean_component, extract_archive, inspect_archive, ArchiveInspection,
    ExtractSummary,
};
use crate::vault::crypto::{decrypt_chunk, derive_key, encrypt_chunk, random_bytes};
use crate::vault::format::{KdfSpec, ShardHeader, AEAD_TAG_LEN, HEADER_LEN, MAX_SHARDS};
use crate::vault::models::{
    CoverInfo, CoverInspectResult, ExtractResult, HideRequest, HideResult, ProgressEvent,
    ShardGroupInfo, ShardOutput, ShardScanResult, SourceInfo,
};
use crate::vault::stego::{
    embed_lsb, extract_prefix, plaintext_capacity, psnr_db, raw_embed_capacity,
    read_container_from_image, save_png_optimized, to_rgba_checked,
};

pub const DEFAULT_GEN_WIDTH: u32 = 1920;
pub const DEFAULT_GEN_HEIGHT: u32 = 1080;
const MAX_EXPANDED_IMAGES: usize = 2_000;
const MAX_ARCHIVE_BYTES: u64 = 768 * 1024 * 1024;

fn is_supported_image(path: &Path) -> bool {
    path.extension()
        .and_then(|s| s.to_str())
        .map(|s| {
            matches!(
                s.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "bmp" | "webp"
            )
        })
        .unwrap_or(false)
}

/// Expand folders one level deep and deduplicate image paths while preserving a deterministic order.
pub fn expand_image_paths(paths: &[String]) -> Result<Vec<PathBuf>> {
    let mut found: BTreeMap<String, PathBuf> = BTreeMap::new();
    for raw in paths {
        let path = Path::new(raw);
        ensure!(path.exists(), "所选路径不存在: {raw}");
        if path.is_dir() {
            let mut entries: Vec<PathBuf> = fs::read_dir(path)?
                .filter_map(|e| e.ok().map(|entry| entry.path()))
                .filter(|p| p.is_file() && is_supported_image(p))
                .collect();
            entries.sort();
            for p in entries {
                insert_unique(&mut found, p);
            }
        } else if path.is_file() && is_supported_image(path) {
            insert_unique(&mut found, path.to_path_buf());
        }
        ensure!(
            found.len() <= MAX_EXPANDED_IMAGES,
            "一次最多处理 {MAX_EXPANDED_IMAGES} 张图片"
        );
    }
    Ok(found.into_values().collect())
}

fn insert_unique(map: &mut BTreeMap<String, PathBuf>, path: PathBuf) {
    let key = fs::canonicalize(&path)
        .unwrap_or_else(|_| path.clone())
        .to_string_lossy()
        .to_string();
    map.entry(key).or_insert(path);
}

fn load_rgba(path: &Path) -> Result<RgbaImage> {
    let img = image::open(path).with_context(|| format!("无法解码图片: {}", path.display()))?;
    to_rgba_checked(img, &path.display().to_string())
}

pub fn inspect_covers(paths: Vec<String>) -> Result<CoverInspectResult> {
    let files = expand_image_paths(&paths)?;
    let mut covers = Vec::new();
    let mut skipped = 0usize;
    for path in files {
        let result = (|| -> Result<CoverInfo> {
            let (width, height) = image::image_dimensions(&path)?;
            ensure!(
                (width as u64) * (height as u64) <= 150_000_000,
                "图片超过 1.5 亿像素"
            );
            ensure!(
                plaintext_capacity(width, height, 1) >= 1024,
                "图片太小，扣除头部后可用容量不足 1 KiB"
            );
            Ok(CoverInfo {
                path: path.to_string_lossy().to_string(),
                name: path
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default(),
                width,
                height,
                capacity_1_bit: plaintext_capacity(width, height, 1),
                capacity_2_bit: plaintext_capacity(width, height, 2),
            })
        })();
        match result {
            Ok(info) => covers.push(info),
            Err(_) => skipped += 1,
        }
    }
    Ok(CoverInspectResult {
        covers,
        skipped_count: skipped,
    })
}

pub fn inspect_source(
    source_path: &str,
    respect_gitignore: bool,
    include_git: bool,
) -> Result<SourceInfo> {
    let path = Path::new(source_path);
    ensure!(path.exists(), "所选文件或文件夹不存在");
    let meta = fs::metadata(path)?;
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string());
    if meta.is_file() {
        return Ok(SourceInfo {
            path: source_path.to_string(),
            name,
            size: meta.len(),
            kind: "file".to_string(),
            file_count: 1,
        });
    }
    ensure!(meta.is_dir(), "所选路径不是普通文件或文件夹");
    let mut builder = WalkBuilder::new(path);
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
    let mut size = 0u64;
    let mut file_count = 0u64;
    for entry in builder.build() {
        let entry = entry.with_context(|| format!("扫描目录失败: {}", path.display()))?;
        if entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            size = size.saturating_add(entry.metadata()?.len());
            file_count += 1;
        }
    }
    Ok(SourceInfo {
        path: source_path.to_string(),
        name,
        size,
        kind: "directory".to_string(),
        file_count,
    })
}

/// Generate smooth abstract artwork without high-entropy pixel noise so PNG compresses well
/// outside the payload-carrying region (LSB embedding itself provides texture).
pub fn generate_art_cover(width: u32, height: u32, seed: u64) -> RgbaImage {
    let base_w = 240u32;
    let base_h = ((base_w as u64 * height as u64) / width.max(1) as u64).max(32) as u32;
    let palettes: [[(u8, u8, u8); 4]; 5] = [
        [
            (15, 55, 52),
            (68, 184, 156),
            (242, 196, 109),
            (235, 238, 224),
        ],
        [
            (35, 34, 74),
            (119, 99, 194),
            (245, 139, 111),
            (249, 222, 177),
        ],
        [
            (24, 43, 74),
            (58, 132, 181),
            (139, 211, 199),
            (242, 238, 218),
        ],
        [(65, 31, 43), (177, 71, 92), (241, 154, 98), (247, 224, 184)],
        [
            (30, 48, 30),
            (105, 161, 78),
            (213, 224, 118),
            (244, 239, 214),
        ],
    ];
    let palette = palettes[(seed % palettes.len() as u64) as usize];
    let mut small = RgbaImage::new(base_w, base_h);
    for y in 0..base_h {
        for x in 0..base_w {
            let u = x as f32 / base_w as f32;
            let v = y as f32 / base_h as f32;
            let wave = (u * 9.0 + (v * 7.0 + seed as f32 * 0.0001).sin() * 1.8).sin() * 0.5 + 0.5;
            let band = (u * 2.3 - v * 1.7 + wave * 0.35).clamp(0.0, 0.999);
            let idx = (band * 4.0) as usize;
            let (r1, g1, b1) = palette[idx.min(3)];
            let (r2, g2, b2) = palette[(idx + 1).min(3)];
            let t = (band * 4.0).fract();
            let glow = ((u - 0.7).powi(2) + (v - 0.35).powi(2)) * 1.5;
            let mix = (t * 0.65 + glow * 0.2).clamp(0.0, 1.0);
            let lerp = |a: u8, b: u8| (a as f32 + (b as f32 - a as f32) * mix) as u8;
            small.put_pixel(
                x,
                y,
                image::Rgba([lerp(r1, r2), lerp(g1, g2), lerp(b1, b2), 255]),
            );
        }
    }
    image::imageops::resize(&small, width, height, image::imageops::FilterType::Triangle)
}

fn read_header_only(image: &RgbaImage) -> Option<(ShardHeader, [u8; HEADER_LEN])> {
    for bpc in [1u8, 2u8] {
        if raw_embed_capacity(image.width(), image.height(), bpc) < HEADER_LEN as u64 {
            continue;
        }
        let bytes = extract_prefix(image, HEADER_LEN, bpc).ok()?;
        if let Ok(header) = ShardHeader::decode(&bytes) {
            if header.bits_per_channel == bpc {
                let mut canonical = [0u8; HEADER_LEN];
                canonical.copy_from_slice(&bytes);
                return Some((header, canonical));
            }
        }
    }
    None
}

pub fn scan_shards(paths: Vec<String>) -> Result<ShardScanResult> {
    let files = expand_image_paths(&paths)?;
    let scanned_images = files.len();
    let mut groups: BTreeMap<String, (ShardHeader, BTreeMap<u32, String>)> = BTreeMap::new();
    let mut ignored_images = 0usize;
    let mut ignored_paths = Vec::new();

    for path in files {
        let label = path.to_string_lossy().to_string();
        let found = load_rgba(&path).ok().and_then(|img| read_header_only(&img));
        if let Some((header, _)) = found {
            let key = hex_encode(&header.group_id);
            if let Some((existing, indices)) = groups.get_mut(&key) {
                if existing.shard_count == header.shard_count
                    && existing.archive_size == header.archive_size
                    && existing.salt == header.salt
                    && existing.kdf_profile == header.kdf_profile
                    && existing.bits_per_channel == header.bits_per_channel
                {
                    indices.entry(header.shard_index).or_insert(label);
                } else {
                    ignored_images += 1;
                    if ignored_paths.len() < 20 {
                        ignored_paths.push(label);
                    }
                }
            } else {
                let mut indices = BTreeMap::new();
                indices.insert(header.shard_index, label);
                groups.insert(key, (header, indices));
            }
        } else {
            ignored_images += 1;
            if ignored_paths.len() < 20 {
                ignored_paths.push(label);
            }
        }
    }

    let mut result_groups: Vec<ShardGroupInfo> = groups
        .into_iter()
        .map(|(group_id, (header, index_map))| {
            let found_indices: Vec<u32> = index_map.keys().copied().collect();
            let missing_indices: Vec<u32> = (0..header.shard_count)
                .filter(|i| !index_map.contains_key(i))
                .collect();
            let paths: Vec<String> = index_map.into_values().collect();
            ShardGroupInfo {
                short_id: group_id.chars().take(8).collect(),
                group_id,
                shard_count: header.shard_count,
                found_count: found_indices.len() as u32,
                archive_size: header.archive_size,
                complete: missing_indices.is_empty(),
                found_indices,
                missing_indices,
                paths,
            }
        })
        .collect();
    result_groups.sort_by(|a, b| {
        b.found_count
            .cmp(&a.found_count)
            .then(a.group_id.cmp(&b.group_id))
    });

    Ok(ShardScanResult {
        groups: result_groups,
        scanned_images,
        ignored_images,
        ignored_paths,
    })
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 0xf) as usize] as char);
    }
    s
}

fn sha256_hex(bytes: &[u8]) -> String {
    hex_encode(&Sha256::digest(bytes))
}

enum ChunkPlan {
    Existing {
        cover_index: usize,
        take: usize,
    },
    Generated {
        take: usize,
        width: u32,
        height: u32,
    },
}

/// Choose a compact canvas for small/last shards instead of always using 1080p.
fn generated_cover_dimensions(take: usize, bpc: u8) -> (u32, u32) {
    let full_cap = plaintext_capacity(DEFAULT_GEN_WIDTH, DEFAULT_GEN_HEIGHT, bpc);
    if take as u64 >= (full_cap as f64 * 0.72) as u64 {
        return (DEFAULT_GEN_WIDTH, DEFAULT_GEN_HEIGHT);
    }
    let target_pixels = (take as f64 * 8.0 / (3.0 * bpc as f64)) * 1.08;
    let height =
        (((target_pixels / 1.55).sqrt() / 32.0).ceil() as u32 * 32).clamp(128, DEFAULT_GEN_HEIGHT);
    let mut width = (((target_pixels / height as f64).ceil() / 64.0).ceil() as u32 * 64)
        .clamp(256, DEFAULT_GEN_WIDTH);
    while plaintext_capacity(width, height, bpc) < take as u64 && width <= DEFAULT_GEN_WIDTH - 64 {
        width += 64;
    }
    (width, height)
}

struct CoverCandidate {
    path: PathBuf,
    width: u32,
    height: u32,
    capacity: usize,
}

fn create_unique_output_dir(base: &Path, stem: &str) -> Result<PathBuf> {
    ensure!(base.is_dir(), "输出目录不存在: {}", base.display());
    let clean_stem: String = stem
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
        .take(36)
        .collect();
    let base_name = format!(
        "{}-pxvault",
        if clean_stem.is_empty() {
            "vault"
        } else {
            &clean_stem
        }
    );
    for i in 0..10_000u32 {
        let name = if i == 0 {
            base_name.clone()
        } else {
            format!("{base_name}-{i}")
        };
        let candidate = base.join(name);
        match fs::create_dir(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e).context("创建输出文件夹失败"),
        }
    }
    bail!("无法创建唯一输出文件夹")
}

fn send_progress(
    progress: &dyn Fn(ProgressEvent),
    percent: u8,
    stage: &str,
    message: impl Into<String>,
) {
    progress(ProgressEvent {
        stage: stage.to_string(),
        percent,
        message: message.into(),
    });
}

pub fn hide_payload(req: &HideRequest, progress: impl Fn(ProgressEvent)) -> Result<HideResult> {
    let started = Instant::now();
    let progress = &progress;
    ensure!(!req.password.is_empty(), "加密密码不能为空");
    ensure!(req.password.len() <= 1024, "密码长度异常");
    ensure!(
        req.bits_per_channel == 1 || req.bits_per_channel == 2,
        "LSB 深度只能是 1 或 2"
    );
    KdfSpec::from_profile(req.kdf_profile)?;
    if let Some(mb) = req.max_shard_mb {
        ensure!(
            mb.is_finite() && mb >= 0.05 && mb <= 1024.0,
            "单图分片上限需在 0.05 MiB 到 1024 MiB 之间"
        );
    }
    let output_base = Path::new(&req.output_dir);
    ensure!(output_base.is_dir(), "请选择有效的输出目录");

    send_progress(progress, 3, "archive", "正在扫描目录并压缩归档…");
    let built = build_archive(&req.source_path, req.respect_gitignore, req.include_git)?;
    let archive_size = built.bytes.len() as u64;
    ensure!(archive_size as usize == built.bytes.len(), "归档大小溢出");
    ensure!(
        (archive_size as usize) <= MAX_ARCHIVE_BYTES as usize,
        "压缩归档过大"
    );
    let sha256 = sha256_hex(&built.bytes);

    let cover_files = expand_image_paths(&req.cover_paths)?;
    let mut covers: Vec<CoverCandidate> = Vec::new();
    for path in cover_files {
        let (width, height) = image::image_dimensions(&path)
            .with_context(|| format!("读取载体尺寸失败: {}", path.display()))?;
        let capacity = plaintext_capacity(width, height, req.bits_per_channel) as usize;
        ensure!(
            capacity >= 1024,
            "载体图片太小或格式异常: {}",
            path.display()
        );
        covers.push(CoverCandidate {
            path,
            width,
            height,
            capacity,
        });
    }

    send_progress(progress, 10, "plan", "正在计算多图分片方案…");
    let gen_capacity =
        plaintext_capacity(DEFAULT_GEN_WIDTH, DEFAULT_GEN_HEIGHT, req.bits_per_channel) as usize;
    let explicit_limit = req.max_shard_mb.map(|mb| (mb * 1024.0 * 1024.0) as usize);
    let max_existing_cap = covers
        .iter()
        .map(|c| c.capacity)
        .max()
        .unwrap_or(gen_capacity);
    let auto_target = if covers.is_empty() {
        gen_capacity
    } else {
        ((archive_size as usize) + covers.len() - 1) / covers.len()
    };
    let target = explicit_limit
        .map(|limit| limit.min(max_existing_cap))
        .unwrap_or_else(|| auto_target.min(max_existing_cap))
        .max(1);

    let mut plans = Vec::new();
    let mut remaining = built.bytes.len();
    for (cover_index, cover) in covers.iter().enumerate() {
        if remaining == 0 {
            break;
        }
        let take = remaining
            .min(cover.capacity)
            .min(target)
            .max(1)
            .min(remaining);
        plans.push(ChunkPlan::Existing { cover_index, take });
        remaining -= take;
    }

    let gen_take_limit = explicit_limit
        .map(|limit| limit.min(gen_capacity))
        .unwrap_or(gen_capacity)
        .max(1);
    if remaining > 0 {
        ensure!(
            req.auto_generate_covers,
            "所选载体的可用容量不足，还差约 {:.2} MiB。请添加更多载体图片、调大 LSB 深度，或开启“容量不足时自动生成补充图”。",
            remaining as f64 / 1024.0 / 1024.0
        );
        while remaining > 0 {
            let take = remaining.min(gen_take_limit).max(1);
            let (width, height) = generated_cover_dimensions(take, req.bits_per_channel);
            plans.push(ChunkPlan::Generated {
                take,
                width,
                height,
            });
            remaining -= take;
        }
    }
    ensure!(plans.len() <= MAX_SHARDS as usize, "生成的分片数量超过上限");
    let total_shards = plans.len() as u32;

    send_progress(progress, 16, "crypto", "正在使用 Argon2id 派生加密密钥…");
    let salt = random_bytes::<16>();
    let group_id = random_bytes::<16>();
    let key = derive_key(&req.password, &salt, req.kdf_profile)?;

    let source = Path::new(&req.source_path);
    let stem = if source.is_dir() {
        source.file_name()
    } else {
        source.file_stem()
    }
    .map(|s| s.to_string_lossy().to_string())
    .unwrap_or_else(|| clean_component(&built.root_name));
    let output_folder = create_unique_output_dir(output_base, &stem)?;

    let work_result: Result<Vec<ShardOutput>> = (|| {
        let mut outputs = Vec::with_capacity(plans.len());
        let mut cursor = 0usize;
        for (idx, plan) in plans.iter().enumerate() {
            let (mut rgba, take, width, height, generated) = match plan {
                ChunkPlan::Existing { cover_index, take } => {
                    let c = &covers[*cover_index];
                    let rgba = load_rgba(&c.path)?;
                    ensure!(
                        rgba.width() == c.width && rgba.height() == c.height,
                        "载体尺寸在处理过程中发生变化: {}",
                        c.path.display()
                    );
                    (rgba, *take, c.width, c.height, false)
                }
                ChunkPlan::Generated {
                    take,
                    width,
                    height,
                } => {
                    let seed = u64::from_le_bytes(group_id[..8].try_into().unwrap())
                        .wrapping_add(idx as u64 * 7919);
                    let rgba = generate_art_cover(*width, *height, seed);
                    (rgba, *take, *width, *height, true)
                }
            };

            let end = cursor + take;
            let plaintext = &built.bytes[cursor..end];
            cursor = end;
            let header = ShardHeader {
                kdf_profile: req.kdf_profile,
                bits_per_channel: req.bits_per_channel,
                shard_index: idx as u32,
                shard_count: total_shards,
                group_id,
                salt,
                nonce: random_bytes::<24>(),
                archive_size,
                payload_len: (plaintext.len() + AEAD_TAG_LEN) as u32,
            };
            let aad = header.encode();
            let ciphertext = encrypt_chunk(&key, &header.nonce, plaintext, &aad)?;

            let mut container = Vec::with_capacity(HEADER_LEN + ciphertext.len());
            container.extend_from_slice(&aad);
            container.extend_from_slice(&ciphertext);

            let original_for_psnr = rgba.clone();
            embed_lsb(&mut rgba, &container, req.bits_per_channel)?;
            let quality = psnr_db(&original_for_psnr, &rgba);

            let file_name = format!("{stem}_pxvault_{:03}of{total_shards:03}.png", idx + 1);
            let out_path = output_folder.join(&file_name);
            save_png_optimized(&rgba, &out_path)?;
            let dyn_img = DynamicImage::ImageRgba8(rgba);
            let file_size_bytes = fs::metadata(&out_path)?.len();
            let thumb = dyn_img.thumbnail(360, 240);
            let mut thumb_buf = Cursor::new(Vec::new());
            thumb
                .write_to(&mut thumb_buf, ImageFormat::Png)
                .context("生成预览缩略图失败")?;
            let thumbnail_data_url = format!(
                "data:image/png;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(thumb_buf.into_inner())
            );
            let raw_capacity = raw_embed_capacity(width, height, req.bits_per_channel);
            let embedded_bytes = (HEADER_LEN + ciphertext.len()) as u64;
            let usage_percent = embedded_bytes as f64 * 100.0 / raw_capacity.max(1) as f64;

            outputs.push(ShardOutput {
                path: out_path.to_string_lossy().to_string(),
                file_name,
                width,
                height,
                payload_bytes: take as u64,
                file_size_bytes,
                embedded_bytes,
                capacity_bytes: plaintext_capacity(width, height, req.bits_per_channel),
                usage_percent,
                psnr_db: quality,
                thumbnail_data_url,
                generated,
            });
            let pct = 20 + ((idx + 1) * 76 / plans.len()) as u8;
            send_progress(
                progress,
                pct.min(96),
                "embed",
                format!("已生成第 {} / {} 张藏图", idx + 1, total_shards),
            );
        }
        Ok(outputs)
    })();

    let shards = match work_result {
        Ok(s) => s,
        Err(err) => {
            let _ = fs::remove_dir_all(&output_folder);
            return Err(err);
        }
    };
    let average_psnr_db = shards.iter().map(|s| s.psnr_db).sum::<f64>() / shards.len() as f64;
    let output_images_total_bytes = shards.iter().map(|s| s.file_size_bytes).sum();
    send_progress(progress, 100, "done", "全部藏图生成完毕");

    Ok(HideResult {
        output_dir: output_folder.to_string_lossy().to_string(),
        output_images_total_bytes,
        archive_size,
        source_size: built.source_size,
        uncompressed_size: built.uncompressed_size,
        compression_ratio: if built.uncompressed_size > 0 {
            archive_size as f64 / built.uncompressed_size as f64
        } else {
            0.0
        },
        file_count: built.file_count,
        dir_count: built.dir_count,
        skipped_symlinks: built.skipped_symlinks,
        shard_count: total_shards,
        bits_per_channel: req.bits_per_channel,
        average_psnr_db,
        sha256,
        elapsed_ms: started.elapsed().as_millis(),
        shards,
    })
}

#[derive(Debug)]
pub struct DecryptedBundle {
    pub bytes: Vec<u8>,
    pub summary: ArchiveInspection,
    pub sha256: String,
    pub shard_count: u32,
}

pub fn decrypt_for_inspection(
    paths: &[String],
    password: &str,
    progress: impl Fn(ProgressEvent),
) -> Result<DecryptedBundle> {
    ensure!(!password.is_empty(), "请输入解密密码");
    let progress = &progress;
    send_progress(progress, 2, "scan", "正在读取藏图像素与分片头…");
    let files = expand_image_paths(paths)?;
    ensure!(!files.is_empty(), "未找到可识别的图片文件");

    struct ShardRecord {
        header: ShardHeader,
        ciphertext: Vec<u8>,
        aad: [u8; HEADER_LEN],
    }
    let mut records = Vec::new();
    for path in files {
        let image = load_rgba(&path)?;
        let (header, ciphertext, aad) =
            read_container_from_image(&image).with_context(|| format!("{}", path.display()))?;
        records.push(ShardRecord {
            header,
            ciphertext,
            aad,
        });
    }

    let first_group = records[0].header.group_id;
    ensure!(
        records.iter().all(|r| r.header.group_id == first_group),
        "所选图片包含多组不同的藏图，请按分组分别解密"
    );
    let expected_count = records[0].header.shard_count;
    let first_salt = records[0].header.salt;
    let archive_size = records[0].header.archive_size;
    let bpc = records[0].header.bits_per_channel;
    let kdf_profile = records[0].header.kdf_profile;
    for record in &records {
        ensure!(
            record.header.shard_count == expected_count
                && record.header.salt == first_salt
                && record.header.archive_size == archive_size
                && record.header.bits_per_channel == bpc
                && record.header.kdf_profile == kdf_profile,
            "分片头部参数不一致，可能混入了不同批次的藏图"
        );
    }
    records.sort_by_key(|r| r.header.shard_index);

    let mut present = HashSet::new();
    let mut duplicates = Vec::new();
    for record in &records {
        if !present.insert(record.header.shard_index) {
            duplicates.push(record.header.shard_index + 1);
        }
    }
    ensure!(
        duplicates.is_empty(),
        "同一分片重复选择了多次: {:?}",
        duplicates
    );
    let missing: Vec<u32> = (0..expected_count)
        .filter(|i| !present.contains(i))
        .map(|i| i + 1)
        .collect();
    if !missing.is_empty() {
        let preview = missing
            .iter()
            .take(20)
            .map(u32::to_string)
            .collect::<Vec<_>>()
            .join("、");
        bail!(
            "分片不完整：共 {} 张，缺少第 {}{} 张。请补全后再解密（支持乱序选择）。",
            expected_count,
            preview,
            if missing.len() > 20 {
                format!(" 等 {} 张", missing.len())
            } else {
                String::new()
            }
        );
    }
    ensure!(
        archive_size > 0 && archive_size <= MAX_ARCHIVE_BYTES,
        "归档大小超出允许范围"
    );

    send_progress(progress, 12, "crypto", "正在派生解密密钥（Argon2id）…");
    let key = derive_key(password, &first_salt, kdf_profile)?;
    let mut archive = Vec::with_capacity(archive_size as usize);
    for (idx, record) in records.iter().enumerate() {
        ensure!(
            record.ciphertext.len() == record.header.payload_len as usize,
            "第 {} 张分片密文长度不匹配",
            record.header.shard_index + 1
        );
        let plain = decrypt_chunk(&key, &record.header.nonce, &record.ciphertext, &record.aad)
            .with_context(|| format!("第 {} 张分片校验失败", record.header.shard_index + 1))?;
        archive.extend_from_slice(&plain);
        let pct = 18 + ((idx + 1) * 74 / records.len()) as u8;
        send_progress(
            progress,
            pct.min(92),
            "decrypt",
            format!("已解密校验 {} / {} 个分片", idx + 1, records.len()),
        );
    }
    ensure!(
        archive.len() as u64 == archive_size,
        "重组后的归档大小与分片头记录不一致"
    );
    send_progress(progress, 96, "verify", "正在检查归档目录与文件列表…");
    let summary = inspect_archive(&archive)?;
    let sha256 = sha256_hex(&archive);
    Ok(DecryptedBundle {
        bytes: archive,
        summary,
        sha256,
        shard_count: expected_count,
    })
}

pub fn extract_bytes_to(
    bytes: &[u8],
    destination: &str,
    overwrite: bool,
) -> Result<(String, ExtractSummary)> {
    let dest = Path::new(destination);
    let summary = extract_archive(bytes, dest, overwrite)?;
    Ok((destination.to_string(), summary))
}

pub fn create_demo_cover_files(directory: &Path, count: u32) -> Result<Vec<String>> {
    fs::create_dir_all(directory).context("创建测试封面目录失败")?;
    let count = count.clamp(1, 20);
    let mut paths = Vec::new();
    for i in 0..count {
        let seed = u64::from_le_bytes(random_bytes::<8>()) ^ (i as u64 * 997);
        let image = generate_art_cover(DEFAULT_GEN_WIDTH, DEFAULT_GEN_HEIGHT, seed);
        let path = directory.join(format!("pixel-cover-{:02}.png", i + 1));
        DynamicImage::ImageRgba8(image)
            .write_to(&mut fs::File::create(&path)?, ImageFormat::Png)
            .context("保存测试封面失败")?;
        paths.push(path.to_string_lossy().to_string());
    }
    Ok(paths)
}

pub fn extract_summary_to_result(destination: String, summary: ExtractSummary) -> ExtractResult {
    ExtractResult {
        destination,
        extracted_files: summary.extracted_files,
        extracted_dirs: summary.extracted_dirs,
        uncompressed_size: summary.uncompressed_size,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::format::{KDF_OWASP_BASELINE, KDF_STRONG};

    #[test]
    fn full_multi_shard_flow_handles_shuffled_shards_and_rejects_missing_or_wrong_password() {
        let tmp = tempfile::tempdir().unwrap();
        let repo = tmp.path().join("sample-project");
        fs::create_dir_all(repo.join("src")).unwrap();
        fs::write(repo.join("README.md"), b"# sample project\n").unwrap();
        fs::write(repo.join("src/lib.rs"), b"pub fn answer() -> u8 { 42 }\n").unwrap();
        // Use OS randomness to make sure ZIP compression cannot collapse it.
        let mut rng = rand::rngs::OsRng;
        let mut truly_random = vec![0u8; 280_000];
        rand::RngCore::fill_bytes(&mut rng, &mut truly_random);
        fs::write(repo.join("assets.bin"), &truly_random).unwrap();

        let covers_dir = tmp.path().join("covers");
        fs::create_dir_all(&covers_dir).unwrap();
        let cover_paths = create_demo_cover_files(&covers_dir, 1).unwrap();
        // Shrink the single user cover by using a smaller existing PNG; extras are auto-generated.
        let small_cover = tmp.path().join("small.png");
        DynamicImage::ImageRgba8(generate_art_cover(640, 480, 42))
            .write_to(
                &mut fs::File::create(&small_cover).unwrap(),
                ImageFormat::Png,
            )
            .unwrap();
        let original_cover_bytes = fs::read(&small_cover).unwrap();

        let out_parent = tmp.path().join("vaults");
        fs::create_dir(&out_parent).unwrap();
        let req = HideRequest {
            source_path: repo.to_string_lossy().to_string(),
            cover_paths: vec![
                small_cover.to_string_lossy().to_string(),
                cover_paths[0].clone(),
            ],
            output_dir: out_parent.to_string_lossy().to_string(),
            password: "a very strong passphrase 2026".to_string(),
            bits_per_channel: 1,
            max_shard_mb: None,
            kdf_profile: KDF_OWASP_BASELINE,
            respect_gitignore: true,
            include_git: false,
            auto_generate_covers: true,
        };
        let hidden = hide_payload(&req, |_| {}).unwrap();
        assert!(hidden.shard_count >= 2);
        assert_eq!(
            hidden.output_images_total_bytes,
            hidden
                .shards
                .iter()
                .map(|s| fs::metadata(&s.path).unwrap().len())
                .sum::<u64>()
        );
        for shard in &hidden.shards {
            assert_eq!(
                shard.file_size_bytes,
                fs::metadata(&shard.path).unwrap().len()
            );
        }
        assert_eq!(fs::read(&small_cover).unwrap(), original_cover_bytes);
        assert!(hidden.average_psnr_db > 45.0);

        // Add an ordinary photo into the output folder; scanner should ignore it.
        let unrelated = Path::new(&hidden.output_dir).join("ordinary-photo.png");
        DynamicImage::ImageRgba8(generate_art_cover(800, 600, 999))
            .write_to(&mut fs::File::create(&unrelated).unwrap(), ImageFormat::Png)
            .unwrap();
        let scan = scan_shards(vec![hidden.output_dir.clone()]).unwrap();
        assert_eq!(scan.groups.len(), 1);
        assert!(scan.groups[0].complete);
        assert!(scan.ignored_images >= 1);

        let mut shuffled = scan.groups[0].paths.clone();
        shuffled.reverse();
        let duplicate_copy = tmp.path().join("duplicate-copy.png");
        fs::copy(&shuffled[0], &duplicate_copy).unwrap();
        shuffled.push(duplicate_copy.to_string_lossy().to_string()); // same shard index at another path
        assert!(decrypt_for_inspection(&shuffled, &req.password, |_| {}).is_err());
        shuffled.pop();
        let decrypted = decrypt_for_inspection(&shuffled, &req.password, |_| {}).unwrap();
        assert_eq!(decrypted.sha256, hidden.sha256);
        assert_eq!(decrypted.summary.root_name, "sample-project");

        assert!(decrypt_for_inspection(&shuffled, "wrong password", |_| {}).is_err());
        let missing = shuffled[1..].to_vec();
        let err = match decrypt_for_inspection(&missing, &req.password, |_| {}) {
            Ok(_) => panic!("expected missing shard error"),
            Err(err) => err,
        };
        assert!(err.to_string().contains("缺少"));

        let extract_dir = tmp.path().join("restored");
        fs::create_dir(&extract_dir).unwrap();
        extract_bytes_to(&decrypted.bytes, extract_dir.to_str().unwrap(), false).unwrap();
        assert_eq!(
            fs::read(extract_dir.join("sample-project/assets.bin")).unwrap(),
            truly_random
        );
        assert_eq!(
            fs::read_to_string(extract_dir.join("sample-project/src/lib.rs")).unwrap(),
            "pub fn answer() -> u8 { 42 }\n"
        );
    }

    #[test]
    fn insufficient_capacity_without_auto_generation_explains_deficit() {
        let tmp = tempfile::tempdir().unwrap();
        let source = tmp.path().join("payload.bin");
        let mut data = vec![0u8; 200_000];
        rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut data);
        fs::write(&source, &data).unwrap();
        let tiny = tmp.path().join("tiny.png");
        DynamicImage::ImageRgba8(generate_art_cover(400, 300, 1))
            .write_to(&mut fs::File::create(&tiny).unwrap(), ImageFormat::Png)
            .unwrap();
        let out = tmp.path().join("out");
        fs::create_dir(&out).unwrap();
        let req = HideRequest {
            source_path: source.to_string_lossy().to_string(),
            cover_paths: vec![tiny.to_string_lossy().to_string()],
            output_dir: out.to_string_lossy().to_string(),
            password: "pass".to_string(),
            bits_per_channel: 1,
            max_shard_mb: None,
            kdf_profile: KDF_STRONG,
            respect_gitignore: true,
            include_git: false,
            auto_generate_covers: false,
        };
        // Capacity check runs before expensive KDF, so strong profile is safe here.
        let err = match hide_payload(&req, |_| {}) {
            Ok(_) => panic!("expected capacity error"),
            Err(err) => err.to_string(),
        };
        assert!(err.contains("容量不足"), "unexpected error: {err}");
        assert_eq!(fs::read_dir(&out).unwrap().count(), 0);
    }

    #[test]
    fn generated_covers_report_exact_png_size_without_noise_bloat() {
        let tmp = tempfile::tempdir().unwrap();
        let source = tmp.path().join("random-payload.bin");
        let mut data = vec![0u8; 700_000];
        rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut data);
        fs::write(&source, &data).unwrap();
        let out = tmp.path().join("out");
        fs::create_dir(&out).unwrap();

        let hidden = hide_payload(
            &HideRequest {
                source_path: source.to_string_lossy().to_string(),
                cover_paths: vec![],
                output_dir: out.to_string_lossy().to_string(),
                password: "strong generated cover pass".to_string(),
                bits_per_channel: 1,
                max_shard_mb: None,
                kdf_profile: KDF_OWASP_BASELINE,
                respect_gitignore: true,
                include_git: false,
                auto_generate_covers: true,
            },
            |_| {},
        )
        .unwrap();

        assert_eq!(hidden.shard_count, 1);
        let shard = &hidden.shards[0];
        assert!(shard.generated);
        assert_eq!(
            shard.file_size_bytes,
            fs::metadata(&shard.path).unwrap().len()
        );
        assert_eq!(hidden.output_images_total_bytes, shard.file_size_bytes);
        // Smooth synthetic base + encrypted LSB data should be well below the old 3.8 MB noise bloat.
        assert!(
            shard.file_size_bytes < 2_000_000,
            "generated PNG unexpectedly large: {} bytes",
            shard.file_size_bytes
        );

        let decrypted =
            decrypt_for_inspection(&[shard.path.clone()], "strong generated cover pass", |_| {})
                .unwrap();
        assert_eq!(decrypted.bytes.len() as u64, hidden.archive_size);
    }

    #[test]
    fn tiny_document_auto_cover_png_is_compact() {
        let tmp = tempfile::tempdir().unwrap();
        let source = tmp.path().join("lesson.docx");
        let mut data = vec![0u8; 28 * 1024];
        rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut data);
        fs::write(&source, &data).unwrap();
        let out = tmp.path().join("out");
        fs::create_dir(&out).unwrap();
        let hidden = hide_payload(
            &HideRequest {
                source_path: source.to_string_lossy().to_string(),
                cover_paths: vec![],
                output_dir: out.to_string_lossy().to_string(),
                password: "test pass 123".to_string(),
                bits_per_channel: 1,
                max_shard_mb: None,
                kdf_profile: KDF_OWASP_BASELINE,
                respect_gitignore: true,
                include_git: false,
                auto_generate_covers: true,
            },
            |_| {},
        )
        .unwrap();
        let shard = &hidden.shards[0];
        assert!(plaintext_capacity(shard.width, shard.height, 1) >= hidden.archive_size);
        assert!(shard.width < DEFAULT_GEN_WIDTH);
        assert!(
            shard.file_size_bytes < 160_000,
            "unexpected tiny document PNG size: {} at {}x{}",
            shard.file_size_bytes,
            shard.width,
            shard.height
        );
        let decrypted =
            decrypt_for_inspection(&[shard.path.clone()], "test pass 123", |_| {}).unwrap();
        assert_eq!(decrypted.bytes.len() as u64, hidden.archive_size);
    }
}
