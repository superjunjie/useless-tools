use anyhow::{anyhow, Result};
use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    Key, XChaCha20Poly1305, XNonce,
};
use rand::{rngs::OsRng, RngCore};
use zeroize::Zeroizing;

use crate::vault::format::KdfSpec;

pub fn random_bytes<const N: usize>() -> [u8; N] {
    let mut out = [0u8; N];
    OsRng.fill_bytes(&mut out);
    out
}

pub fn derive_key(password: &str, salt: &[u8; 16], profile: u8) -> Result<Zeroizing<[u8; 32]>> {
    anyhow::ensure!(!password.is_empty(), "密码不能为空");
    let spec = KdfSpec::from_profile(profile)?;
    let params = Params::new(spec.memory_kib, spec.iterations, spec.parallelism, Some(32))
        .map_err(|e| anyhow!("无效的 Argon2id 参数: {e}"))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = Zeroizing::new([0u8; 32]);
    argon2
        .hash_password_into(password.as_bytes(), salt, &mut key[..])
        .map_err(|e| anyhow!("密码密钥派生失败: {e}"))?;
    Ok(key)
}

pub fn encrypt_chunk(
    key: &[u8; 32],
    nonce: &[u8; 24],
    plaintext: &[u8],
    aad: &[u8],
) -> Result<Vec<u8>> {
    let cipher = XChaCha20Poly1305::new(Key::from_slice(key));
    cipher
        .encrypt(
            XNonce::from_slice(nonce),
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .map_err(|_| anyhow!("分片加密失败"))
}

pub fn decrypt_chunk(
    key: &[u8; 32],
    nonce: &[u8; 24],
    ciphertext: &[u8],
    aad: &[u8],
) -> Result<Vec<u8>> {
    let cipher = XChaCha20Poly1305::new(Key::from_slice(key));
    cipher
        .decrypt(
            XNonce::from_slice(nonce),
            Payload {
                msg: ciphertext,
                aad,
            },
        )
        .map_err(|_| anyhow!("密码错误或分片数据已被篡改（认证校验未通过）"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::format::KDF_OWASP_BASELINE;

    #[test]
    fn authenticated_encryption_detects_wrong_password_and_aad_tampering() {
        let salt = random_bytes::<16>();
        let nonce = random_bytes::<24>();
        let key = derive_key("correct horse battery staple", &salt, KDF_OWASP_BASELINE).unwrap();
        let aad = b"shard-header";
        let encrypted = encrypt_chunk(&key, &nonce, b"secret repo contents", aad).unwrap();
        assert_ne!(encrypted, b"secret repo contents");
        assert_eq!(
            decrypt_chunk(&key, &nonce, &encrypted, aad).unwrap(),
            b"secret repo contents"
        );

        let wrong_key = derive_key("wrong password", &salt, KDF_OWASP_BASELINE).unwrap();
        assert!(decrypt_chunk(&wrong_key, &nonce, &encrypted, aad).is_err());
        assert!(decrypt_chunk(&key, &nonce, &encrypted, b"other-header").is_err());
    }
}
