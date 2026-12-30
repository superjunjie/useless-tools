use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverInfo {
    pub path: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub capacity_1_bit: u64,
    pub capacity_2_bit: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverInspectResult {
    pub covers: Vec<CoverInfo>,
    pub skipped_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceInfo {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub kind: String,
    pub file_count: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HideRequest {
    pub source_path: String,
    pub cover_paths: Vec<String>,
    pub output_dir: String,
    pub password: String,
    pub bits_per_channel: u8,
    pub max_shard_mb: Option<f64>,
    pub kdf_profile: u8,
    pub respect_gitignore: bool,
    pub include_git: bool,
    pub auto_generate_covers: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShardOutput {
    pub path: String,
    pub file_name: String,
    pub width: u32,
    pub height: u32,
    pub payload_bytes: u64,
    pub file_size_bytes: u64,
    pub embedded_bytes: u64,
    pub capacity_bytes: u64,
    pub usage_percent: f64,
    pub psnr_db: f64,
    pub thumbnail_data_url: String,
    pub generated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HideResult {
    pub output_dir: String,
    pub output_images_total_bytes: u64,
    pub archive_size: u64,
    pub source_size: u64,
    pub uncompressed_size: u64,
    pub compression_ratio: f64,
    pub file_count: u64,
    pub dir_count: u64,
    pub skipped_symlinks: u64,
    pub shard_count: u32,
    pub bits_per_channel: u8,
    pub average_psnr_db: f64,
    pub sha256: String,
    pub elapsed_ms: u128,
    pub shards: Vec<ShardOutput>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShardGroupInfo {
    pub group_id: String,
    pub short_id: String,
    pub shard_count: u32,
    pub found_count: u32,
    pub archive_size: u64,
    pub complete: bool,
    pub found_indices: Vec<u32>,
    pub missing_indices: Vec<u32>,
    pub paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShardScanResult {
    pub groups: Vec<ShardGroupInfo>,
    pub scanned_images: usize,
    pub ignored_images: usize,
    pub ignored_paths: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectRequest {
    pub paths: Vec<String>,
    pub password: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryPreview {
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectResult {
    pub session_id: String,
    pub root_name: String,
    pub archive_size: u64,
    pub uncompressed_size: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub skipped_symlinks: u64,
    pub sha256: String,
    pub entries: Vec<EntryPreview>,
    pub truncated: bool,
    pub shard_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractResult {
    pub destination: String,
    pub extracted_files: u64,
    pub extracted_dirs: u64,
    pub uncompressed_size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub stage: String,
    pub percent: u8,
    pub message: String,
}
