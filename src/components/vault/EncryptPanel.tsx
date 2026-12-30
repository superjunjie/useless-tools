import { useEffect, useRef, useState } from "react";
import {
  HiOutlineArrowRight,
  HiOutlineCheckCircle,
  HiOutlineCpuChip,
  HiOutlineDocumentText,
  HiOutlineFolder,
  HiOutlineFolderOpen,
  HiOutlineKey,
  HiOutlineLockClosed,
  HiOutlinePhoto,
  HiOutlineSparkles,
  HiOutlineSquares2X2,
  HiOutlineTrash,
} from "react-icons/hi2";
import type {
  ToastTone,
  VaultCoverInfo,
  VaultHideResult,
  VaultProgressEvent,
  VaultSourceInfo,
} from "../../types";
import { isTauriRuntime } from "../../lib/backend";
import {
  isVaultImageName,
  pickVaultDirectory,
  pickVaultImageFolder,
  pickVaultImages,
  pickVaultSource,
  vaultError,
  vaultGeneratePassword,
  vaultGenerateDemoCovers,
  vaultHidePayload,
  vaultInspectCovers,
  vaultInspectSource,
  vaultOpenPath,
} from "../../lib/vault";
import {
  estimateVaultArchiveBytes,
  formatVaultBytes,
  formatVaultDiskBytes,
  shortVaultPath,
} from "../../lib/vaultFormat";
import {
  VaultCopyButton,
  VaultError,
  VaultPasswordField,
  VaultProgress,
  VaultSection,
  type VaultNativeDrop,
} from "./VaultShared";

export function EncryptPanel({
  active,
  nativeDrop,
  onNotify,
}: {
  active: boolean;
  nativeDrop: VaultNativeDrop | null;
  onNotify: (message: string, tone?: ToastTone) => void;
}) {
  const [sourceMode, setSourceMode] = useState<"file" | "directory">("file");
  const [source, setSource] = useState<VaultSourceInfo | null>(null);
  const [sourceBusy, setSourceBusy] = useState(false);
  const [respectGitignore, setRespectGitignore] = useState(true);
  const [includeGit, setIncludeGit] = useState(false);
  const [covers, setCovers] = useState<VaultCoverInfo[]>([]);
  const [coverBusy, setCoverBusy] = useState(false);
  const [bitsPerChannel, setBitsPerChannel] = useState<1 | 2>(1);
  const [maxShardMb, setMaxShardMb] = useState("");
  const [autoGenerate, setAutoGenerate] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [generatingKey, setGeneratingKey] = useState(false);
  const [keyNotice, setKeyNotice] = useState<string | null>(null);
  const [kdfProfile, setKdfProfile] = useState<1 | 2>(1);
  const [outputDir, setOutputDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<VaultProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VaultHideResult | null>(null);

  const sourceRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const handledDrop = useRef(0);

  const loadSource = async (path: string, forcedKind?: "file" | "directory") => {
    setSourceBusy(true);
    setError(null);
    try {
      const info = await vaultInspectSource(path, respectGitignore, includeGit);
      setSource(info);
      setSourceMode(forcedKind ?? info.kind);
      setResult(null);
    } catch (err) {
      setError(vaultError(err));
    } finally {
      setSourceBusy(false);
    }
  };

  useEffect(() => {
    if (!source || source.kind !== "directory") return;
    void vaultInspectSource(source.path, respectGitignore, includeGit)
      .then(setSource)
      .catch((err) => setError(vaultError(err)));
    // Re-run only when directory filter switches change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [respectGitignore, includeGit]);

  const addCovers = async (paths: string[]) => {
    if (!paths.length) return;
    setCoverBusy(true);
    setError(null);
    try {
      const res = await vaultInspectCovers(paths);
      setCovers((prev) => {
        const map = new Map(prev.map((item) => [item.path, item]));
        res.covers.forEach((item) => map.set(item.path, item));
        return [...map.values()];
      });
      if (res.skippedCount > 0) {
        onNotify(`已跳过 ${res.skippedCount} 张损坏或过小的图片`, "info");
      } else if (res.covers.length === 0) {
        onNotify("没有找到可用的 PNG / JPG / BMP / WebP 图片", "info");
      }
      setResult(null);
    } catch (err) {
      setError(vaultError(err));
    } finally {
      setCoverBusy(false);
    }
  };

  useEffect(() => {
    if (!nativeDrop || nativeDrop.seq === handledDrop.current) return;
    handledDrop.current = nativeDrop.seq;
    if (!active || nativeDrop.paths.length === 0) return;
    const { x, y, paths } = nativeDrop;
    const inside = (el: HTMLDivElement | null) => {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    };
    if (inside(sourceRef.current)) {
      void loadSource(paths[0]);
    } else if (inside(coverRef.current)) {
      void addCovers(paths);
    } else {
      const nonImages = paths.filter((p) => !isVaultImageName(p));
      if (nonImages.length && (!source || source.path !== nonImages[0])) {
        void loadSource(nonImages[0]);
        const images = paths.filter(isVaultImageName);
        if (images.length) void addCovers(images);
      } else {
        void addCovers(paths);
      }
    }
    // Trigger only for a new native drop event while encryption mode is active.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeDrop, active]);

  const chooseSource = async () => {
    const path = await pickVaultSource(sourceMode).catch((err) => {
      setError(vaultError(err));
      return null;
    });
    if (path) await loadSource(path);
  };

  const chooseCovers = async (folder: boolean) => {
    try {
      const picked = folder ? await pickVaultImageFolder() : await pickVaultImages();
      if (!picked || (Array.isArray(picked) && picked.length === 0)) return;
      await addCovers(Array.isArray(picked) ? picked : [picked]);
    } catch (err) {
      setError(vaultError(err));
    }
  };

  const makeTestCovers = async () => {
    setCoverBusy(true);
    try {
      const res = await vaultGenerateDemoCovers(4);
      setCovers((prev) => {
        const map = new Map(prev.map((c) => [c.path, c]));
        res.covers.forEach((c) => map.set(c.path, c));
        return [...map.values()];
      });
      onNotify("已生成 4 张测试封面图，原文件保存在应用缓存中");
    } catch (err) {
      setError(vaultError(err));
    } finally {
      setCoverBusy(false);
    }
  };

  const fillBrowserDemo = async () => {
    setSourceMode("directory");
    await loadSource("/Users/demo/Projects/nebula-web", "directory");
    const res = await vaultInspectCovers([
      "/Users/demo/Pictures/春日海岸.png",
      "/Users/demo/Pictures/花园午后.png",
      "/Users/demo/Pictures/暖色建筑.png",
    ]);
    setCovers(res.covers);
    setPassword("berry vault · aurora 2026");
    setConfirmPassword("berry vault · aurora 2026");
    setOutputDir("/Users/demo/Desktop/像素藏图输出");
  };

  const chooseOutput = async () => {
    const path = await pickVaultDirectory("选择藏图输出位置");
    if (path) setOutputDir(path);
  };

  const generatePassword = async () => {
    if (generatingKey) return;
    setGeneratingKey(true);
    setError(null);
    try {
      const generated = await vaultGeneratePassword();
      setPassword(generated);
      setConfirmPassword(generated);
      setKeyNotice("已填入两栏并复制到剪贴板（未写入剪贴板历史）；点小眼睛可查看");
      onNotify("密钥已生成并复制到剪贴板");
    } catch (err) {
      setError(vaultError(err));
    } finally {
      setGeneratingKey(false);
    }
  };

  const capacityOf = (c: VaultCoverInfo) =>
    bitsPerChannel === 1 ? c.capacity1Bit : c.capacity2Bit;
  const totalCapacity = covers.reduce((sum, c) => sum + capacityOf(c), 0);
  const estimatedArchive = source
    ? estimateVaultArchiveBytes(source.size, source.kind, source.name)
    : 0;
  const estimatedShards = !estimatedArchive
    ? 0
    : covers.length === 0
      ? Math.max(1, Math.ceil(estimatedArchive / (bitsPerChannel === 1 ? 777_488 : 1_555_000)))
      : Math.max(1, Math.ceil(estimatedArchive / Math.max(1, totalCapacity / covers.length)));
  const gaugePercent =
    totalCapacity > 0 && estimatedArchive > 0
      ? Math.min(100, (estimatedArchive / totalCapacity) * 100)
      : 0;

  const submit = async () => {
    setError(null);
    if (!source) return setError("请先选择要藏入的文档或代码仓库文件夹。");
    if (!outputDir) return setError("请选择藏图输出目录。");
    if (password.length < 6) return setError("密码至少需要 6 个字符，建议使用 12 位以上密码。");
    if (password !== confirmPassword) return setError("两次输入的密码不一致，请检查确认密码。");
    const limit = maxShardMb ? Number(maxShardMb) : null;
    if (limit !== null && (!Number.isFinite(limit) || limit < 0.05 || limit > 1024)) {
      return setError("单张分片上限需在 0.05 到 1024 MB 之间。");
    }
    setBusy(true);
    setProgress({ stage: "start", percent: 1, message: "正在准备藏图…" });
    try {
      const res = await vaultHidePayload(
        {
          sourcePath: source.path,
          coverPaths: covers.map((c) => c.path),
          outputDir,
          password,
          bitsPerChannel,
          maxShardMb: limit,
          kdfProfile,
          respectGitignore,
          includeGit,
          autoGenerateCovers: autoGenerate,
        },
        setProgress,
      );
      setResult(res);
      setProgress(null);
      onNotify(`藏图完成，共生成 ${res.shardCount} 张无损 PNG`);
    } catch (err) {
      setError(vaultError(err));
      setProgress(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vault-layout" data-testid="vault-encrypt-pane">
      <div className="vault-workflow">
        <VaultError message={error} onClose={() => setError(null)} />

        <VaultSection
          step="01"
          title="要藏什么？"
          subtitle="单个文档、压缩包，或完整的代码仓库文件夹"
          action={
            !isTauriRuntime() ? (
              <button type="button" className="vault-link-btn" onClick={fillBrowserDemo} data-testid="vault-fill-encrypt-demo">
                <HiOutlineSparkles />填充演示素材
              </button>
            ) : source ? (
              <button type="button" className="vault-link-btn" onClick={() => { setSource(null); setResult(null); }}>
                <HiOutlineTrash />清除
              </button>
            ) : undefined
          }
        >
          <div className="vault-chip-tabs" role="tablist" aria-label="来源类型">
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === "file"}
              className={sourceMode === "file" ? "is-active" : ""}
              onClick={() => {
                setSourceMode("file");
                if (source && source.kind !== "file") setSource(null);
              }}
            >
              <HiOutlineDocumentText />单个文档
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === "directory"}
              className={sourceMode === "directory" ? "is-active" : ""}
              onClick={() => {
                setSourceMode("directory");
                if (source && source.kind !== "directory") setSource(null);
              }}
            >
              <HiOutlineFolder />文件夹 / 代码仓库
            </button>
          </div>

          <div ref={sourceRef}>
            {!source ? (
              <button
                type="button"
                className="vault-dropzone"
                onClick={chooseSource}
                disabled={sourceBusy}
                data-testid="vault-source-drop"
              >
                <span className="vault-drop-icon">
                  {sourceMode === "file" ? <HiOutlineDocumentText /> : <HiOutlineFolderOpen />}
                </span>
                <span className="vault-drop-copy">
                  <strong>{sourceBusy ? "正在读取目录信息…" : sourceMode === "file" ? "拖入一个文件，或点击浏览" : "拖入一个文件夹 / Git 仓库"}</strong>
                  <small>仅在本机处理，不上传任何内容</small>
                </span>
                <span className="vault-btn vault-btn-soft vault-btn-sm">选择</span>
              </button>
            ) : (
              <div className="vault-selected-item" data-testid="vault-source-card">
                <span className="vault-selected-icon">
                  {source.kind === "directory" ? <HiOutlineFolder /> : <HiOutlineDocumentText />}
                </span>
                <div className="vault-selected-copy">
                  <strong>{source.name}</strong>
                  <p title={source.path}>{shortVaultPath(source.path, 66)}</p>
                  <div>
                    <span>{formatVaultBytes(source.size)}</span>
                    <i>·</i>
                    <span>{source.fileCount.toLocaleString()} 个文件</span>
                  </div>
                </div>
                <button type="button" className="vault-btn vault-btn-ghost vault-btn-sm" onClick={chooseSource}>
                  更换
                </button>
              </div>
            )}
          </div>

          {sourceMode === "directory" ? (
            <>
              <div className="vault-checks" data-testid="vault-dir-options">
                <label>
                  <input
                    type="checkbox"
                    checked={respectGitignore}
                    onChange={(e) => setRespectGitignore(e.target.checked)}
                  />
                  <span>遵循 <code>.gitignore</code>，跳过依赖和构建产物</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={includeGit}
                    onChange={(e) => setIncludeGit(e.target.checked)}
                  />
                  <span>包含 <code>.git</code> 历史目录（默认不含，体积更小）</span>
                </label>
              </div>
              <p className="vault-note">隐藏文件（如 <code>.env</code>）也会被打包加密；符号链接会安全跳过并计数。原始内容单批上限 512 MiB。</p>
            </>
          ) : (
            <p className="vault-note">单文件直接打包加密；zip、jpg、docx 等已压缩格式体积变化很小。单批上限 512 MiB。</p>
          )}
        </VaultSection>

        <VaultSection
          step="02"
          title="用哪张图来藏？"
          subtitle="不修改原图；输出为新的无损 PNG，也可以完全不选载体"
          action={
            covers.length > 0 ? (
              <button type="button" className="vault-link-btn" onClick={() => setCovers([])} disabled={busy}>
                <HiOutlineTrash />清空 {covers.length} 张
              </button>
            ) : undefined
          }
        >
          <div ref={coverRef} className="vault-cover-box">
            <div className="vault-cover-box-icon"><HiOutlinePhoto /></div>
            <div className="vault-cover-box-copy">
              <strong>{covers.length ? `已选 ${covers.length} 张载体图片` : "留空则由程序按载荷自动生成小画布封面"}</strong>
              <small>支持 PNG / JPG / BMP / WebP 作输入，输出固定为无损 PNG</small>
            </div>
            <div className="vault-btn-group">
              <button type="button" className="vault-btn vault-btn-soft vault-btn-sm" onClick={() => chooseCovers(false)} disabled={coverBusy || busy} data-testid="vault-add-covers">
                <HiOutlinePhoto />选图片
              </button>
              <button type="button" className="vault-btn vault-btn-ghost vault-btn-sm" onClick={() => chooseCovers(true)} disabled={coverBusy || busy}>
                <HiOutlineFolderOpen />文件夹
              </button>
              <button type="button" className="vault-btn vault-btn-ghost vault-btn-sm is-berry" onClick={makeTestCovers} disabled={coverBusy || busy}>
                <HiOutlineSparkles />{coverBusy ? "处理中…" : "生成测试图"}
              </button>
            </div>
          </div>

          {covers.length > 0 && (
            <div className="vault-cover-list">
              {covers.map((cover, index) => (
                <div className="vault-cover-chip" key={cover.path}>
                  <span className="vault-cover-index">{index + 1}</span>
                  <div>
                    <strong title={cover.path}>{cover.name}</strong>
                    <small>{cover.width}×{cover.height} · 可藏 {formatVaultBytes(capacityOf(cover))}</small>
                  </div>
                  <button type="button" onClick={() => setCovers((prev) => prev.filter((c) => c.path !== cover.path))} aria-label={`移除 ${cover.name}`}>×</button>
                </div>
              ))}
            </div>
          )}

          <div className="vault-option-block">
            <span className="vault-label">LSB 嵌入深度</span>
            <div className="vault-choice-grid">
              <button type="button" className={`vault-choice ${bitsPerChannel === 1 ? "is-active" : ""}`} onClick={() => setBitsPerChannel(1)}>
                <strong><HiOutlineSquares2X2 />低痕迹 · 1-bit</strong>
                <p>只改 RGB 最低一位，几乎看不出差别；每 1080p 图约藏 759 KB。</p>
              </button>
              <button type="button" className={`vault-choice ${bitsPerChannel === 2 ? "is-active" : ""}`} onClick={() => setBitsPerChannel(2)}>
                <strong><HiOutlineCpuChip />高密度 · 2-bit</strong>
                <p>容量翻倍，适合较大文档；单通道最大变化 3/255。</p>
              </button>
            </div>
          </div>

          <div className="vault-inline-options">
            <div>
              <span className="vault-label">单张分片上限</span>
              <div className="vault-chip-tabs small">
                {[{ l: "自动均摊", v: "" }, { l: "1 MB", v: "1" }, { l: "2 MB", v: "2" }, { l: "5 MB", v: "5" }].map((p) => (
                  <button type="button" key={p.l} className={maxShardMb === p.v ? "is-active" : ""} onClick={() => setMaxShardMb(p.v)}>{p.l}</button>
                ))}
              </div>
            </div>
            <label className="vault-single-check">
              <input type="checkbox" checked={autoGenerate} onChange={(e) => setAutoGenerate(e.target.checked)} />
              <span>容量不足时自动补图<small>小文件自动匹配小尺寸画布</small></span>
            </label>
          </div>
        </VaultSection>

        <VaultSection
          step="03"
          title="密码与保存位置"
          subtitle="密码只存在当前内存里，忘记后无法找回明文"
          action={
            <button
              type="button"
              className="vault-btn vault-btn-soft vault-btn-sm vault-gen-key-btn"
              onClick={generatePassword}
              disabled={busy || generatingKey}
              data-testid="vault-generate-password"
            >
              <HiOutlineKey />{generatingKey ? "生成中…" : "生成密钥"}
            </button>
          }
        >
          <div className="vault-password-grid">
            <VaultPasswordField value={password} onChange={(value) => { setPassword(value); setKeyNotice(null); }} label="加密密码" placeholder="建议 12 位以上密码或口令短语" strength testId="vault-hide-password" />
            <VaultPasswordField value={confirmPassword} onChange={(value) => { setConfirmPassword(value); setKeyNotice(null); }} label="确认密码" placeholder="再次输入密码" testId="vault-hide-confirm" />
          </div>
          {keyNotice && (
            <p className="vault-key-notice" data-testid="vault-key-notice"><HiOutlineCheckCircle />{keyNotice}</p>
          )}
          {confirmPassword && (
            <p className={`vault-match ${password === confirmPassword ? "is-ok" : "is-bad"}`}>
              {password === confirmPassword ? "两次输入一致" : "两次输入的密码不一致"}
            </p>
          )}

          <div className="vault-two-col-fields">
            <div>
              <label className="vault-label" htmlFor="vault-kdf">密钥派生强度</label>
              <select id="vault-kdf" className="vault-select" value={kdfProfile} onChange={(e) => setKdfProfile(Number(e.target.value) as 1 | 2)}>
                <option value={1}>均衡防护 · Argon2id 19 MiB / 2 轮（默认）</option>
                <option value={2}>高强度 · Argon2id 64 MiB / 3 轮</option>
              </select>
            </div>
            <div>
              <label className="vault-label">输出位置</label>
              <div className="vault-path-field">
                <input readOnly value={outputDir} placeholder="选择保存藏图的文件夹" onClick={chooseOutput} />
                <button type="button" className="vault-btn vault-btn-soft vault-btn-sm" onClick={chooseOutput} data-testid="vault-output-btn">浏览</button>
              </div>
            </div>
          </div>
        </VaultSection>
      </div>

      <aside className="vault-rail">
        <div className="vault-card vault-summary-card">
          <span className="vault-kicker">CAPACITY & CIPHER</span>
          <h3>容量与加密摘要</h3>
          <div className="vault-metric-list">
            <div><span>原始内容</span><strong>{source ? formatVaultBytes(source.size) : "—"}</strong></div>
            <div><span>预估 ZIP 归档</span><strong>{estimatedArchive ? `≈ ${formatVaultBytes(estimatedArchive)}` : "—"}</strong></div>
            <div><span>已选载体容量</span><strong>{covers.length ? formatVaultBytes(totalCapacity) : "自动补图"}</strong></div>
          </div>
          <div className="vault-capacity-bar">
            <div><i style={{ width: `${covers.length ? Math.max(4, gaugePercent) : 0}%` }} /></div>
            <span>{covers.length ? `载体预估占用 ${gaugePercent.toFixed(0)}%` : "按载荷自适应小画布"}</span>
          </div>
          <div className="vault-estimate-tile">
            <span>预计输出</span>
            <strong>{estimatedShards ? `${estimatedShards} 张` : "—"}</strong>
            <small>自动新建子文件夹，绝不覆盖原图</small>
          </div>
          <div className="vault-fact-list">
            <div><HiOutlineLockClosed /><span>加密</span><strong>XChaCha20-Poly1305</strong></div>
            <div><HiOutlineCheckCircle /><span>完整性</span><strong>逐片 AEAD 认证</strong></div>
          </div>
          <VaultProgress value={progress} />
          <button type="button" className="vault-btn vault-btn-primary vault-btn-block" onClick={submit} disabled={busy || !source} data-testid="vault-hide-submit">
            <HiOutlineLockClosed />{busy ? "正在加密并嵌入像素…" : "开始加密藏入"}<HiOutlineArrowRight />
          </button>
          <p className="vault-rail-note">请通过“文件 / 原图”发送 PNG，压缩图、截图或转 JPG 都会破坏数据。</p>
        </div>

        {result && (
          <div className="vault-card vault-result-card" data-testid="vault-hide-result">
            <div className="vault-result-banner">
              <HiOutlineCheckCircle />
              <div>
                <strong>已生成 {result.shardCount} 张藏图</strong>
                <span>耗时 {(result.elapsedMs / 1000).toFixed(1)} 秒 · PSNR {result.averagePsnrDb.toFixed(1)} dB</span>
              </div>
            </div>
            <div className="vault-result-metrics">
              <div><span>ZIP 归档</span><strong>{formatVaultBytes(result.archiveSize)}</strong></div>
              <div><span>PNG 文件总计</span><strong>{formatVaultDiskBytes(result.outputImagesTotalBytes)}</strong></div>
            </div>
            <p className="vault-note">“PNG 文件总计”对应访达/资源管理器中全部图片的体积总和。</p>
            <div className="vault-result-dir">
              <span title={result.outputDir}>{shortVaultPath(result.outputDir, 32)}</span>
              <button type="button" className="vault-link-btn" onClick={() => void vaultOpenPath(result.outputDir)}>打开</button>
            </div>
            <div className="vault-shard-grid">
              {result.shards.map((shard, i) => (
                <div className="vault-shard-card" key={shard.path}>
                  <img src={shard.thumbnailDataUrl} alt={`藏图第 ${i + 1} 张`} />
                  <div className="vault-shard-body">
                    <strong>第 {i + 1} 张{shard.generated ? " · 自动图" : ""}</strong>
                    <span className="vault-shard-dims">{shard.width} × {shard.height} · 容量占用 {shard.usagePercent.toFixed(0)}%</span>
                    <div className="vault-shard-sizes">
                      <span>藏入 <b>{formatVaultBytes(shard.payloadBytes)}</b></span>
                      <span title={`精确大小 ${shard.fileSizeBytes.toLocaleString()} 字节`}>PNG <b>{formatVaultDiskBytes(shard.fileSizeBytes)}</b></span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="vault-hash-row">
              <code>{result.sha256.slice(0, 14)}…{result.sha256.slice(-6)}</code>
              <VaultCopyButton text={result.sha256} />
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
