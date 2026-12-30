use anyhow::{bail, ensure, Result};

pub const MAGIC: &[u8; 8] = b"PXVLT01!";
pub const VERSION: u8 = 1;
pub const CIPHER_XCHACHA20: u8 = 1;
pub const HEADER_LEN: usize = 96;
pub const AEAD_TAG_LEN: usize = 16;
pub const MAX_SHARDS: u32 = 100_000;

pub const KDF_OWASP_BASELINE: u8 = 1;
pub const KDF_STRONG: u8 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KdfSpec {
    pub profile: u8,
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
}

impl KdfSpec {
    pub fn from_profile(profile: u8) -> Result<Self> {
        match profile {
            KDF_OWASP_BASELINE => Ok(Self {
                profile: KDF_OWASP_BASELINE,
                memory_kib: 19_456,
                iterations: 2,
                parallelism: 1,
            }),
            KDF_STRONG => Ok(Self {
                profile: KDF_STRONG,
                memory_kib: 65_536,
                iterations: 3,
                parallelism: 1,
            }),
            other => bail!("不支持的密钥派生档位: {other}"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShardHeader {
    pub kdf_profile: u8,
    pub bits_per_channel: u8,
    pub shard_index: u32,
    pub shard_count: u32,
    pub group_id: [u8; 16],
    pub salt: [u8; 16],
    pub nonce: [u8; 24],
    pub archive_size: u64,
    pub payload_len: u32,
}

impl ShardHeader {
    pub fn encode(&self) -> [u8; HEADER_LEN] {
        let mut out = [0u8; HEADER_LEN];
        out[0..8].copy_from_slice(MAGIC);
        out[8] = VERSION;
        out[9] = self.kdf_profile;
        out[10] = CIPHER_XCHACHA20;
        out[11] = self.bits_per_channel;
        out[12..16].copy_from_slice(&self.shard_index.to_le_bytes());
        out[16..20].copy_from_slice(&self.shard_count.to_le_bytes());
        // 20..24 reserved flags remain zero.
        out[24..40].copy_from_slice(&self.group_id);
        out[40..56].copy_from_slice(&self.salt);
        out[56..80].copy_from_slice(&self.nonce);
        out[80..88].copy_from_slice(&self.archive_size.to_le_bytes());
        out[88..92].copy_from_slice(&self.payload_len.to_le_bytes());
        out
    }

    pub fn decode(bytes: &[u8]) -> Result<Self> {
        ensure!(bytes.len() >= HEADER_LEN, "分片头部不完整");
        ensure!(&bytes[0..8] == MAGIC, "不是像素密匣生成的藏图");
        ensure!(bytes[8] == VERSION, "不支持的藏图版本: {}", bytes[8]);
        KdfSpec::from_profile(bytes[9])?;
        ensure!(bytes[10] == CIPHER_XCHACHA20, "不支持的加密算法标识");
        ensure!(
            bytes[11] == 1 || bytes[11] == 2,
            "不支持的 LSB 嵌入深度: {}",
            bytes[11]
        );
        let shard_index = u32::from_le_bytes(bytes[12..16].try_into().unwrap());
        let shard_count = u32::from_le_bytes(bytes[16..20].try_into().unwrap());
        ensure!(shard_count > 0 && shard_count <= MAX_SHARDS, "分片数量异常");
        ensure!(shard_index < shard_count, "分片序号超出范围");

        let mut group_id = [0u8; 16];
        group_id.copy_from_slice(&bytes[24..40]);
        let mut salt = [0u8; 16];
        salt.copy_from_slice(&bytes[40..56]);
        let mut nonce = [0u8; 24];
        nonce.copy_from_slice(&bytes[56..80]);
        let archive_size = u64::from_le_bytes(bytes[80..88].try_into().unwrap());
        let payload_len = u32::from_le_bytes(bytes[88..92].try_into().unwrap());
        ensure!(payload_len >= AEAD_TAG_LEN as u32, "分片密文长度异常");
        ensure!(archive_size > 0, "归档大小异常");

        Ok(Self {
            kdf_profile: bytes[9],
            bits_per_channel: bytes[11],
            shard_index,
            shard_count,
            group_id,
            salt,
            nonce,
            archive_size,
            payload_len,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn header_roundtrip_and_validation() {
        let header = ShardHeader {
            kdf_profile: KDF_STRONG,
            bits_per_channel: 2,
            shard_index: 2,
            shard_count: 5,
            group_id: [7u8; 16],
            salt: [9u8; 16],
            nonce: [11u8; 24],
            archive_size: 123_456,
            payload_len: 20_016,
        };
        let encoded = header.encode();
        assert_eq!(encoded.len(), HEADER_LEN);
        assert_eq!(ShardHeader::decode(&encoded).unwrap(), header);

        let mut bad = encoded;
        bad[12..16].copy_from_slice(&9u32.to_le_bytes());
        assert!(ShardHeader::decode(&bad).is_err());

        let mut bad_profile = encoded;
        bad_profile[9] = 99;
        assert!(ShardHeader::decode(&bad_profile).is_err());
    }
}
