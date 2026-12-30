use std::fs;
use std::io::{BufWriter, Write};
use std::path::Path;

use anyhow::{bail, ensure, Context, Result};
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{DynamicImage, ExtendedColorType, GenericImageView, ImageEncoder, RgbaImage};

use crate::vault::format::{ShardHeader, HEADER_LEN};

pub const SUPPORTED_BPC: [u8; 2] = [1, 2];

pub fn raw_embed_capacity(width: u32, height: u32, bpc: u8) -> u64 {
    (width as u64)
        .saturating_mul(height as u64)
        .saturating_mul(3 * bpc as u64)
        / 8
}

/// Maximum plaintext bytes for one shard after the header and AEAD tag are accounted for.
pub fn plaintext_capacity(width: u32, height: u32, bpc: u8) -> u64 {
    raw_embed_capacity(width, height, bpc).saturating_sub((HEADER_LEN + 16) as u64)
}

fn validate_bpc(bpc: u8) -> Result<()> {
    ensure!(bpc == 1 || bpc == 2, "仅支持 1-bit 或 2-bit LSB");
    Ok(())
}

/// Embed bytes into R, G, B least-significant bits. Alpha is never modified.
pub fn embed_lsb(image: &mut RgbaImage, data: &[u8], bpc: u8) -> Result<()> {
    validate_bpc(bpc)?;
    let total_bits = data
        .len()
        .checked_mul(8)
        .ok_or_else(|| anyhow::anyhow!("嵌入数据过大"))?;
    ensure!(
        raw_embed_capacity(image.width(), image.height(), bpc) * 8 >= total_bits as u64,
        "载体图片容量不足"
    );

    let mask = ((1u16 << bpc) - 1) as u8;
    let mut bit_pos = 0usize;
    let raw: &mut [u8] = image.as_mut();
    for pixel in raw.chunks_exact_mut(4) {
        for channel in &mut pixel[..3] {
            if bit_pos >= total_bits {
                return Ok(());
            }
            let mut value = 0u8;
            for _ in 0..bpc {
                let byte = data[bit_pos / 8];
                let bit = (byte >> (7 - (bit_pos % 8))) & 1;
                value = (value << 1) | bit;
                bit_pos += 1;
            }
            *channel = (*channel & !mask) | value;
        }
    }
    Ok(())
}

pub fn extract_prefix(image: &RgbaImage, byte_len: usize, bpc: u8) -> Result<Vec<u8>> {
    validate_bpc(bpc)?;
    let total_bits = byte_len
        .checked_mul(8)
        .ok_or_else(|| anyhow::anyhow!("请求读取的字节数过大"))?;
    ensure!(
        raw_embed_capacity(image.width(), image.height(), bpc) * 8 >= total_bits as u64,
        "图片像素容量不足以容纳数据头部"
    );

    let mut out = vec![0u8; byte_len];
    let mut bit_pos = 0usize;
    for pixel in image.as_raw().chunks_exact(4) {
        for channel in &pixel[..3] {
            if bit_pos >= total_bits {
                return Ok(out);
            }
            let mask = (1u8 << bpc) - 1;
            let value = channel & mask;
            for shift in (0..bpc).rev() {
                let bit = (value >> shift) & 1;
                out[bit_pos / 8] |= bit << (7 - (bit_pos % 8));
                bit_pos += 1;
            }
        }
    }
    Ok(out)
}

pub fn read_container_from_image(
    image: &RgbaImage,
) -> Result<(ShardHeader, Vec<u8>, [u8; HEADER_LEN])> {
    for bpc in SUPPORTED_BPC {
        if raw_embed_capacity(image.width(), image.height(), bpc) < HEADER_LEN as u64 {
            continue;
        }
        let header_bytes = extract_prefix(image, HEADER_LEN, bpc)?;
        let Ok(header) = ShardHeader::decode(&header_bytes) else {
            continue;
        };
        if header.bits_per_channel != bpc {
            continue;
        }
        let total = HEADER_LEN
            .checked_add(header.payload_len as usize)
            .ok_or_else(|| anyhow::anyhow!("分片长度溢出"))?;
        ensure!(
            raw_embed_capacity(image.width(), image.height(), bpc) >= total as u64,
            "藏图像素被裁剪，分片数据不完整"
        );
        let all = extract_prefix(image, total, bpc)?;
        let ciphertext = all[HEADER_LEN..].to_vec();
        let mut canonical = [0u8; HEADER_LEN];
        canonical.copy_from_slice(&all[..HEADER_LEN]);
        return Ok((header, ciphertext, canonical));
    }
    bail!("未找到有效的像素密匣数据：图片不是本应用生成的藏图，或已被重新压缩/转存")
}

pub fn to_rgba_checked(img: DynamicImage, path_label: &str) -> Result<RgbaImage> {
    let (w, h) = img.dimensions();
    ensure!(w > 0 && h > 0, "{path_label} 图片尺寸无效");
    ensure!(
        (w as u64) * (h as u64) <= 150_000_000,
        "{path_label} 像素超过 1.5 亿，为避免内存占用过高已拒绝处理"
    );
    Ok(img.to_rgba8())
}

pub fn psnr_db(original: &RgbaImage, stego: &RgbaImage) -> f64 {
    let mut squared_error = 0u64;
    let mut count = 0u64;
    for (a, b) in original
        .as_raw()
        .chunks_exact(4)
        .zip(stego.as_raw().chunks_exact(4))
    {
        for channel in 0..3 {
            let diff = a[channel] as i64 - b[channel] as i64;
            squared_error += (diff * diff) as u64;
            count += 1;
        }
    }
    if count == 0 || squared_error == 0 {
        return 99.0;
    }
    let mse = squared_error as f64 / count as f64;
    10.0 * ((255.0 * 255.0) / mse).log10()
}

/// Losslessly save a stego image with stronger DEFLATE compression and no redundant alpha plane
/// when the source is fully opaque.
pub fn save_png_optimized(image: &RgbaImage, path: &Path) -> Result<()> {
    let file =
        fs::File::create(path).with_context(|| format!("无法创建藏图文件: {}", path.display()))?;
    let mut writer = BufWriter::new(file);
    let encoder =
        PngEncoder::new_with_quality(&mut writer, CompressionType::Default, FilterType::Sub);
    if image.as_raw().chunks_exact(4).all(|pixel| pixel[3] == 255) {
        let mut rgb = Vec::with_capacity(image.width() as usize * image.height() as usize * 3);
        for pixel in image.as_raw().chunks_exact(4) {
            rgb.extend_from_slice(&pixel[..3]);
        }
        encoder
            .write_image(&rgb, image.width(), image.height(), ExtendedColorType::Rgb8)
            .context("保存 RGB PNG 藏图失败")?;
    } else {
        encoder
            .write_image(
                image.as_raw(),
                image.width(),
                image.height(),
                ExtendedColorType::Rgba8,
            )
            .context("保存 RGBA PNG 藏图失败")?;
    }
    writer.flush()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::format::{KDF_OWASP_BASELINE, VERSION};

    #[test]
    fn lsb_roundtrip_preserves_alpha_and_supports_both_depths() {
        for bpc in [1u8, 2u8] {
            let mut img = RgbaImage::from_fn(160, 120, |x, y| {
                image::Rgba([(x % 251) as u8, (y % 253) as u8, ((x + y) % 255) as u8, 37])
            });
            let original = img.clone();
            let original_alpha: Vec<u8> = img.as_raw().chunks_exact(4).map(|p| p[3]).collect();
            let mut data = vec![0u8; HEADER_LEN];
            data[0..8].copy_from_slice(crate::vault::format::MAGIC);
            data[8] = VERSION;
            data[9] = KDF_OWASP_BASELINE;
            data[10] = 1;
            data[11] = bpc;
            data.extend((0..2048).map(|i| (i * 37 % 256) as u8));

            embed_lsb(&mut img, &data, bpc).unwrap();
            let extracted = extract_prefix(&img, data.len(), bpc).unwrap();
            assert_eq!(extracted, data);
            let after_alpha: Vec<u8> = img.as_raw().chunks_exact(4).map(|p| p[3]).collect();
            assert_eq!(original_alpha, after_alpha);
            assert!(psnr_db(&original, &img) > 35.0);
        }
    }
}
