import { useEffect, useRef, useState } from "react";
import {
  HiOutlineArrowRight,
  HiOutlineCheckCircle,
  HiOutlineDocumentText,
  HiOutlineArrowDownTray,
  HiOutlineExclamationCircle,
  HiOutlineFolder,
  HiOutlineFolderOpen,
  HiOutlineLockClosed,
  HiOutlinePhoto,
  HiOutlineShieldCheck,
  HiOutlineSparkles,
  HiOutlineSquares2X2,
  HiOutlineTrash,
} from "react-icons/hi2";
import type {
  ToastTone,
  VaultExtractResult,
  VaultInspectResult,
  VaultProgressEvent,
  VaultShardGroupInfo,
  VaultShardScanResult,
} from "../../types";
import { isTauriRuntime } from "../../lib/backend";
import {
  pickVaultImageFolder,
  pickVaultImages,
  pickVaultDirectory,
  vaultError,
  vaultExportSession,
  vaultInspectShards,
  vaultOpenPath,
  vaultScanShards,
} from "../../lib/vault";
import {
  buildVaultTreeRows,
  formatVaultBytes,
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

export function DecryptPanel({
  active,
  nativeDrop,
  onNotify,
}: {
  active: boolean;
  nativeDrop: VaultNativeDrop | null;
  onNotify: (message: string, tone?: ToastTone) => void;
}) {
  const [candidatePaths, setCandidatePaths] = useState<string[]>([]);
  const [scan, setScan] = useState<VaultShardScanResult | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [destination, setDestination] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<VaultProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<VaultInspectResult | null>(null);
  const [exported, setExported] = useState<VaultExtractResult | null>(null);
  const dropRef = useRef<HTMLDivElement>(null);
  const handledDrop = useRef(0);

  const runScan = async (paths: string[], preferredGroup?: string) => {
    setScanBusy(true);
    setError(null);
    try {
      const result = await vaultScanShards(paths);
      setScan(result);
      const target =
        result.groups.find((g) => g.groupId === (preferredGroup ?? selectedGroupId)) ??
        result.groups[0] ??
        null;
      setSelectedGroupId(target?.groupId ?? null);
      setInspected(null);
      setExported(null);
    } catch (err) {
      setError(vaultError(err));
    } finally {
      setScanBusy(false);
    }
  };

  const addCandidates = async (paths: string[]) => {
    if (!paths.length) return;
    const next = [...new Set([...candidatePaths, ...paths])];
    setCandidatePaths(next);
    await runScan(next);
  };

  useEffect(() => {
    if (!nativeDrop || nativeDrop.seq === handledDrop.current) return;
    handledDrop.current = nativeDrop.seq;
    if (!active || !nativeDrop.paths.length) return;
    void addCandidates(nativeDrop.paths);
    // Trigger only for a new native drop event while decrypt mode is active.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeDrop, active]);

  const group: VaultShardGroupInfo | null =
    scan?.groups.find((g) => g.groupId === selectedGroupId) ?? scan?.groups[0] ?? null;

  const pickImages = async () => {
    const paths = await pickVaultImages("选择藏图分片（可多选）").catch((err) => {
      setError(vaultError(err));
      return [];
    });
    await addCandidates(paths);
  };

  const pickFolder = async () => {
    const folder = await pickVaultImageFolder("选择藏图所在文件夹").catch((err) => {
      setError(vaultError(err));
      return null;
    });
    if (folder) await addCandidates([folder]);
  };

  const pickDestination = async () => {
    const folder = await pickVaultDirectory("选择还原文件导出位置").catch((err) => {
      setError(vaultError(err));
      return null;
    });
    if (folder) setDestination(folder);
  };

  const decryptPreview = async () => {
    if (!group || !group.complete) return;
    if (!password) return setError("请输入这组藏图的加密密码。");
    setBusy(true);
    setError(null);
    setExported(null);
    setProgress({ stage: "start", percent: 1, message: "准备解密…" });
    try {
      const result = await vaultInspectShards(group.paths, password, setProgress);
      setInspected(result);
      setProgress(null);
      onNotify("密码验证通过，已解密到内存等待预览");
    } catch (err) {
      setError(vaultError(err));
      setProgress(null);
    } finally {
      setBusy(false);
    }
  };

  const exportFiles = async () => {
    if (!inspected) return;
    if (!destination) return setError("请先选择导出到的目标文件夹。");
    setBusy(true);
    setError(null);
    try {
      const result = await vaultExportSession(inspected.sessionId, destination, overwrite);
      setExported(result);
      onNotify(`已成功还原 ${result.extractedFiles} 个文件`);
    } catch (err) {
      setError(vaultError(err));
    } finally {
      setBusy(false);
    }
  };

  const fillBrowserDemo = async () => {
    const paths = Array.from({ length: 3 }, (_, i) => `/Users/demo/Downloads/藏图_${i + 1}.png`);
    setCandidatePaths(paths);
    await runScan(paths);
    setPassword("berry vault · aurora 2026");
    setDestination("/Users/demo/Desktop/还原输出");
  };

  const resetAll = () => {
    setCandidatePaths([]);
    setScan(null);
    setSelectedGroupId(null);
    setInspected(null);
    setExported(null);
    setPassword("");
    setError(null);
  };

  const treeRows = inspected ? buildVaultTreeRows(inspected.entries).slice(0, 180) : [];

  return (
    <div className="vault-layout" data-testid="vault-decrypt-pane">
      <div className="vault-workflow">
        <VaultError message={error} onClose={() => setError(null)} />

        <VaultSection
          step="01"
          title="把藏图放进来"
          subtitle="可多选、乱序或选整个文件夹；普通照片会自动忽略"
          action={
            !isTauriRuntime() ? (
              <button type="button" className="vault-link-btn" onClick={fillBrowserDemo} data-testid="vault-fill-decrypt-demo">
                <HiOutlineSparkles />载入示例藏图
              </button>
            ) : scan || candidatePaths.length ? (
              <button type="button" className="vault-link-btn" onClick={resetAll} disabled={busy}>
                <HiOutlineTrash />全部清除
              </button>
            ) : undefined
          }
        >
          <div ref={dropRef}>
            <div className="vault-cover-box vault-shard-drop">
              <div className="vault-cover-box-icon"><HiOutlineSquares2X2 /></div>
              <div className="vault-cover-box-copy">
                <strong>{scanBusy ? "正在扫描像素头并自动分组…" : "拖入藏图 PNG，或选择藏图所在文件夹"}</strong>
                <small>混入其他批次的藏图时会按随机组 ID 分组，可切换选择</small>
              </div>
              <div className="vault-btn-group">
                <button type="button" className="vault-btn vault-btn-soft vault-btn-sm" onClick={pickImages} disabled={scanBusy || busy} data-testid="vault-pick-shards">
                  <HiOutlinePhoto />选藏图
                </button>
                <button type="button" className="vault-btn vault-btn-ghost vault-btn-sm" onClick={pickFolder} disabled={scanBusy || busy} data-testid="vault-pick-shard-folder">
                  <HiOutlineFolderOpen />选所在文件夹
                </button>
              </div>
            </div>
          </div>

          {scan && (
            <div className="vault-scan-summary">
              <span>已扫描 <strong>{scan.scannedImages}</strong> 张图片</span>
              <i>/</i>
              <span>识别到 <strong>{scan.groups.length}</strong> 组藏图</span>
              {scan.ignoredImages > 0 && <><i>/</i><span>忽略 {scan.ignoredImages} 张非藏图</span></>}
            </div>
          )}

          {scan && scan.groups.length === 0 && (
            <div className="vault-empty-hint">
              <HiOutlineExclamationCircle />
              <div><strong>这些图片里没有像素密匣数据</strong><p>请确认图片是原文件 PNG，没有被聊天软件压缩、截图或转成 JPG。</p></div>
            </div>
          )}

          {scan && scan.groups.length > 0 && (
            <div className="vault-group-list" role="radiogroup" aria-label="藏图分组">
              {scan.groups.map((item) => {
                const activeGroup = group?.groupId === item.groupId;
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={activeGroup}
                    key={item.groupId}
                    className={`vault-group-card ${activeGroup ? "is-active" : ""}`}
                    onClick={() => {
                      setSelectedGroupId(item.groupId);
                      setInspected(null);
                      setExported(null);
                    }}
                  >
                    <span className="vault-group-dot"><i /></span>
                    <div>
                      <div className="vault-group-head">
                        <strong>藏图组 #{item.shortId}</strong>
                        <span className={item.complete ? "vault-status-ok" : "vault-status-warn"}>
                          {item.complete ? "分片齐全" : `还缺 ${item.missingIndices.length} 张`}
                        </span>
                      </div>
                      <p>找到 {item.foundCount} / {item.shardCount} 张 · ZIP 归档约 {formatVaultBytes(item.archiveSize)}</p>
                      {!item.complete && (
                        <div className="vault-missing-nums">
                          缺少编号：
                          {item.missingIndices.slice(0, 16).map((n) => <em key={n}>{n + 1}</em>)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </VaultSection>

        <VaultSection step="02" title="验证密码并预览" subtitle="先解密到内存核对文件树，确认无误后再写进磁盘">
          <div className="vault-decrypt-bar">
            <VaultPasswordField
              value={password}
              onChange={setPassword}
              label="藏图密码"
              placeholder="输入藏图时设置的密码"
              testId="vault-decrypt-password"
            />
            <button type="button" className="vault-btn vault-btn-primary vault-decrypt-button" onClick={decryptPreview} disabled={busy || !group?.complete || !password} data-testid="vault-decrypt-submit">
              <HiOutlineLockClosed />{busy && !inspected ? "正在解密…" : "解密并预览"}
            </button>
          </div>
          {group && !group.complete && (
            <p className="vault-warn-line"><HiOutlineExclamationCircle />分片还不完整，补齐上方标出的编号后才能重组。</p>
          )}
          <VaultProgress value={progress} />

          {inspected && (
            <div className="vault-preview" data-testid="vault-inspect-result">
              <div className="vault-preview-head">
                <span className="vault-selected-icon"><HiOutlineFolder /></span>
                <div>
                  <div className="vault-preview-title">
                    <strong>{inspected.rootName}</strong>
                    <span className="vault-status-ok"><HiOutlineShieldCheck />AEAD 认证通过</span>
                  </div>
                  <p>{inspected.fileCount} 个文件 · {inspected.dirCount} 个目录 · 解压后 {formatVaultBytes(inspected.uncompressedSize)} · 由 {inspected.shardCount} 张图重组</p>
                </div>
              </div>
              <div className="vault-file-tree" role="tree" aria-label="还原文件列表">
                {treeRows.map((row) => (
                  <div key={row.key} style={{ paddingLeft: `${row.depth * 18 + 12}px` }}>
                    {row.isDir ? <HiOutlineFolder className="is-folder" /> : <HiOutlineDocumentText />}
                    <span>{row.name}</span>
                    {!row.isDir && <small>{formatVaultBytes(row.size)}</small>}
                  </div>
                ))}
              </div>
              {inspected.truncated && <p className="vault-note">目录较长，此处仅预览部分条目；导出时会还原全部 {inspected.fileCount} 个文件。</p>}
              <div className="vault-hash-row">
                <span>SHA-256</span>
                <code>{inspected.sha256.slice(0, 18)}…{inspected.sha256.slice(-6)}</code>
                <VaultCopyButton text={inspected.sha256} />
              </div>
              {inspected.skippedSymlinks > 0 && <p className="vault-note">藏入时安全跳过了 {inspected.skippedSymlinks} 个符号链接，不会还原软链接。</p>}
            </div>
          )}
        </VaultSection>

        {inspected && (
          <VaultSection step="03" title="导出还原文件" subtitle="按原有目录层级写入选定的目标文件夹">
            <label className="vault-label">导出位置</label>
            <div className="vault-path-field">
              <input readOnly value={destination} placeholder="选择导出到的目标文件夹" onClick={pickDestination} />
              <button type="button" className="vault-btn vault-btn-soft vault-btn-sm" onClick={pickDestination} data-testid="vault-export-destination">浏览</button>
            </div>
            <label className="vault-single-check vault-overwrite-check">
              <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
              <span>允许覆盖同名文件<small>未开启时如发现冲突，会在写入任何文件之前整体中止</small></span>
            </label>
            <div className="vault-export-bar">
              <span><HiOutlineShieldCheck />防 Zip Slip · 防符号链接重定向 · 冲突预检</span>
              <button type="button" className="vault-btn vault-btn-primary" onClick={exportFiles} disabled={busy || !destination} data-testid="vault-export-submit">
                <HiOutlineArrowDownTray />{busy ? "正在导出…" : "导出全部文件"}<HiOutlineArrowRight />
              </button>
            </div>
            {exported && (
              <div className="vault-export-success" data-testid="vault-export-result">
                <HiOutlineCheckCircle />
                <div><strong>已成功还原 {exported.extractedFiles} 个文件</strong><p>{shortVaultPath(exported.destination, 48)} · 共 {formatVaultBytes(exported.uncompressedSize)}</p></div>
                <button type="button" className="vault-btn vault-btn-soft vault-btn-sm" onClick={() => void vaultOpenPath(exported.destination)}>打开目录</button>
              </div>
            )}
          </VaultSection>
        )}
      </div>

      <aside className="vault-rail">
        <div className="vault-card vault-guide-card">
          <span className="vault-kicker">SAFE RECOVERY</span>
          <h3>取回的三道保险</h3>
          <div className="vault-guide-item"><b>1</b><div><strong>分组与齐套核对</strong><p>核对组 ID、总数和序号，缺哪张直接报编号。</p></div></div>
          <div className="vault-guide-item"><b>2</b><div><strong>逐片认证解密</strong><p>密码错误或像素被改，Poly1305 认证立即失败。</p></div></div>
          <div className="vault-guide-item"><b>3</b><div><strong>安全落盘预检</strong><p>先验文件树和冲突，再写入选定目录。</p></div></div>
        </div>
        <div className="vault-card vault-transport-card">
          <HiOutlineLockClosed />
          <div>
            <strong>跨电脑也能解开</strong>
            <p>参数、盐和分片编号都在图片像素头里；格式与独立版 PixelVault 互通，但不依赖它安装在本机。</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
