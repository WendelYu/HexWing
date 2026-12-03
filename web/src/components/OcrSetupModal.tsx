import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Keyboard,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { HotkeyConfig, LiveState, OverlayPositionConfig } from '../../../shared/types';

interface OcrSetupModalProps {
  state: LiveState;
  onClose: () => void;
  onCheckOcrEnv: () => Promise<void>;
  onInstallOcrPack: () => Promise<{ started: boolean; message: string }>;
  onToggleAutoOcr: (enabled: boolean) => Promise<void>;
  onTriggerOcr: () => Promise<void>;
  onSaveHotkeys: (patch: Partial<HotkeyConfig>) => Promise<{ warnings: string[] }>;
  onResetHotkeys: () => Promise<{ warnings: string[] }>;
  onRefreshConnection: () => Promise<void>;
  onSetOverlayPosition: (pos: OverlayPositionConfig) => Promise<void>;
}

const SCAN_PRESETS = ['Alt+Q', 'Alt+X', 'Alt+Z', 'Ctrl+Shift+Q', 'Ctrl+Shift+A', ''];
const BUILD_PRESETS = ['Alt+E', 'Alt+C', 'Alt+V', 'Ctrl+Shift+E', 'Ctrl+Shift+B', ''];
const OVERLAY_PRESETS = ['Alt+H', 'Alt+G', 'Alt+B', 'Ctrl+Shift+H', 'Ctrl+Shift+O', ''];

export function OcrSetupModal({
  state,
  onClose,
  onCheckOcrEnv,
  onInstallOcrPack,
  onToggleAutoOcr,
  onTriggerOcr,
  onSaveHotkeys,
  onResetHotkeys,
  onRefreshConnection,
  onSetOverlayPosition,
}: OcrSetupModalProps) {
  const [copied, setCopied] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);
  const [hkDraft, setHkDraft] = useState<HotkeyConfig>(state.hotkeys);
  const [hkMessage, setHkMessage] = useState<string | null>(null);
  const [hkError, setHkError] = useState<string | null>(null);
  const [savingHk, setSavingHk] = useState(false);
  const [logEntries, setLogEntries] = useState<string[]>([]);
  const [logFilePath, setLogFilePath] = useState<string>('');
  const [logNotice, setLogNotice] = useState<string | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsCopied, setLogsCopied] = useState(false);

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const res = await fetch('/api/logs?limit=80');
      if (res.ok) {
        const data = (await res.json()) as { entries?: string[]; logFilePath?: string };
        setLogEntries(Array.isArray(data.entries) ? data.entries : []);
        setLogFilePath(data.logFilePath || '');
      }
    } catch {
      // Ignore transient fetch errors.
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    setHkDraft(state.hotkeys);
  }, [state.hotkeys]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const exportLogFile = async () => {
    setLogNotice(null);
    try {
      const res = await fetch('/api/logs/export-desktop', { method: 'POST' });
      const data = (await res.json()) as {
        saved?: boolean;
        filePath?: string;
        canceled?: boolean;
        error?: string;
        fallbackDownloadUrl?: string;
        filename?: string;
      };
      if (data.saved) {
        setLogNotice(`已导出完整运行日志到：${data.filePath}`);
        return;
      }
      if (data.canceled) return;
      if (data.error) {
        setLogNotice(`桌面保存失败，已改为浏览器下载 (${data.error})`);
      }
      const a = document.createElement('a');
      a.href = data.fallbackDownloadUrl || '/api/logs/export';
      a.download = data.filename || 'hexwing-diagnostic.log';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setLogNotice('已触发浏览器下载诊断日志文件 (.log)');
    } catch (err) {
      setLogNotice(`导出失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const copyFullLogs = async () => {
    setLogNotice(null);
    try {
      const res = await fetch('/api/logs/export');
      const text = await res.text();
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setLogsCopied(true);
      setLogNotice('完整日志已复制到剪贴板，可直接粘贴发送排查。');
      window.setTimeout(() => setLogsCopied(false), 1800);
    } catch (err) {
      setLogNotice(`复制日志失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const clearLogs = async () => {
    await fetch('/api/logs/clear', { method: 'POST' }).catch(() => undefined);
    await loadLogs();
    setLogNotice('已清空历史日志记录');
  };

  const { ocrStatus, lastOcrDebug } = state;

  const copyCommand = async () => {
    const cmd = ocrStatus.installCommand;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = cmd;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
    }
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleInstall = async () => {
    setInstallNotice(null);
    const res = await onInstallOcrPack();
    setInstallNotice(res.message);
  };

  const handleSaveHotkeys = async () => {
    setSavingHk(true);
    setHkError(null);
    setHkMessage(null);
    try {
      const { warnings } = await onSaveHotkeys(hkDraft);
      setHkMessage(
        warnings.length > 0
          ? `已保存，但存在冲突提醒：${warnings.join('；')}`
          : '快捷键已保存并立即生效（不与游戏 F 区镜头键冲突）',
      );
    } catch (err) {
      setHkError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingHk(false);
    }
  };

  const handleResetHotkeys = async () => {
    setSavingHk(true);
    setHkError(null);
    setHkMessage(null);
    try {
      const { warnings } = await onResetHotkeys();
      setHkMessage(
        warnings.length > 0 ? `已恢复默认，注意：${warnings.join('；')}` : '已恢复默认安全快捷键 (Alt+Q / Alt+E / Alt+H)',
      );
    } catch (err) {
      setHkError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingHk(false);
    }
  };

  const isWin = ocrStatus.platform === 'win32';

  const renderHotkeyRow = (
    label: string,
    field: keyof HotkeyConfig,
    presets: string[],
  ) => (
    <div className="hk-row">
      <span className="hk-label">{label}</span>
      <div className="hk-controls">
        <select
          className="field-select hk-select"
          value={presets.includes(hkDraft[field]) ? hkDraft[field] : '__custom__'}
          onChange={(e) => {
            if (e.target.value !== '__custom__') {
              setHkDraft((prev) => ({ ...prev, [field]: e.target.value }));
            }
          }}
        >
          {presets.map((p) => (
            <option key={p || 'none'} value={p}>
              {p || '禁用此快捷键'}
            </option>
          ))}
          {!presets.includes(hkDraft[field]) && (
            <option value="__custom__">自定义 ({hkDraft[field]})</option>
          )}
        </select>
        <input
          className="field-input hk-input"
          value={hkDraft[field]}
          onChange={(e) => setHkDraft((prev) => ({ ...prev, [field]: e.target.value }))}
          placeholder="如 Alt+Q 或留空禁用"
        />
      </div>
    </div>
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">海克斯自动识别与快捷键设置</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <div className={`ocr-status-card ${state.lcuConnected || state.liveClientConnected ? 'ok' : ''}`}>
            <div className="ocr-status-top">
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
                  对局识别连接状态（阶段：{state.phase}）
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                  客户端 LCU：{state.lcuConnected ? '已连接' : '未连接'} · 对局 Live API (2999)：
                  {state.liveClientConnected ? '已连接' : '等待进游戏'}
                </div>
              </div>
              <button
                type="button"
                className="mini-btn"
                onClick={() => void onRefreshConnection()}
              >
                <RefreshCw size={12} />
                重连对局
              </button>
            </div>
            {state.connectionHint && (
              <div style={{ fontSize: 11, color: '#fde68a', lineHeight: 1.5 }}>
                {state.connectionHint}
              </div>
            )}
          </div>

          <div className={`ocr-status-card ${ocrStatus.ready ? 'ok' : isWin ? 'warn' : ''}`}>
            <div className="ocr-status-top">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {ocrStatus.ready ? (
                  <CheckCircle2 size={18} color="#4ade80" />
                ) : (
                  <Wrench size={18} color="#fbbf24" />
                )}
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
                    {ocrStatus.checking
                      ? '正在检测系统中文 OCR 组件...'
                      : ocrStatus.ready
                        ? `中文 OCR 已就绪 (${ocrStatus.selectedLanguage || 'zh'})`
                        : isWin
                          ? '缺少简体中文 OCR 语言组件'
                          : '当前为非 Windows 平台 (桌面自动识图仅支持 Windows)'}
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                    已检测到语言包:{' '}
                    {ocrStatus.availableLanguages.length > 0
                      ? ocrStatus.availableLanguages.join(', ')
                      : '无'}
                  </div>
                  {isWin && (
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                      后台自动识图进程：
                      <span
                        style={{
                          color:
                            ocrStatus.workerState === 'running'
                              ? '#4ade80'
                              : ocrStatus.workerState === 'error'
                                ? '#fca5a5'
                                : ocrStatus.workerState === 'starting'
                                  ? '#fde047'
                                  : '#94a3b8',
                          fontWeight: 700,
                        }}
                      >
                        {ocrStatus.workerState === 'running'
                          ? '运行中'
                          : ocrStatus.workerState === 'starting'
                            ? '启动中'
                            : ocrStatus.workerState === 'error'
                              ? '启动失败'
                              : '待机中（进入对局后自动启动）'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="mini-btn"
                disabled={ocrStatus.checking}
                onClick={() => void onCheckOcrEnv()}
              >
                <RefreshCw size={12} />
                {ocrStatus.checking ? '检测中' : '重新检测'}
              </button>
            </div>
            {ocrStatus.workerError && (
              <div style={{ fontSize: 11, color: '#fca5a5', lineHeight: 1.5 }}>
                {ocrStatus.workerError}
              </div>
            )}
            {!ocrStatus.ready && ocrStatus.error && (
              <div style={{ fontSize: 11, color: '#fde68a', lineHeight: 1.5 }}>
                {ocrStatus.error}
              </div>
            )}
          </div>

          <div className="site-card">
            <div className="diag-item" style={{ padding: '6px 8px' }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Sparkles size={14} color="#0ac8b9" />
                  双通道自动识别海克斯三选一（免快捷键）
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2, lineHeight: 1.45 }}>
                  参考 Hexsight 与 AramHex 开源方案：直接定位英雄联盟游戏窗口客户区，仅截取标题带并放大至 310px + 三卡独立标题框双通道识别；升级 3/7/11/15 级自动加速检测，画面未变时复用指纹缓存不掉帧，支持刷新重识与选完自动收起。
                </div>
              </div>
              <button
                type="button"
                className={`mini-btn ${state.autoOcrEnabled ? 'active' : ''}`}
                style={{ flexShrink: 0 }}
                onClick={() => void onToggleAutoOcr(!state.autoOcrEnabled)}
              >
                {state.autoOcrEnabled ? '已开启' : '已关闭'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="secondary-btn"
                style={{ fontSize: 12, padding: '6px 10px' }}
                disabled={state.ocrBusy}
                onClick={() => void onTriggerOcr()}
              >
                <ScanSearch size={13} />
                {state.ocrBusy ? '正在识别...' : '立即测试手动识图'}
              </button>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>
                请先将游戏设为「无边框模式」，弹出三选一时可点击测试查看原始识图文字。
              </span>
            </div>

            {lastOcrDebug && (
              <div className="ocr-debug-box">
                <div className="ocr-debug-meta">
                  <span>
                    最近识别 ({lastOcrDebug.mode === 'auto' ? '自动' : '手动'}) ·{' '}
                    {lastOcrDebug.windowSource === 'game-window' ? '已定位游戏窗口' : '主屏幕兜底'}
                    {lastOcrDebug.windowRect
                      ? ` ${lastOcrDebug.windowRect.w}×${lastOcrDebug.windowRect.h}`
                      : ''}
                  </span>
                  <span>
                    命中 {lastOcrDebug.matchedCount} 张 ({lastOcrDebug.passUsed})
                  </span>
                </div>
                <div className="ocr-debug-lines">
                    {lastOcrDebug.rawLines.length > 0
                    ? lastOcrDebug.rawLines
                        .map((l) =>
                          `${
                            l.slotHint !== undefined
                              ? l.layoutHint
                                ? `[${l.layoutHint}卡·卡${l.slotHint + 1}]`
                                : `[卡${l.slotHint + 1}]`
                              : `[x=${l.cx.toFixed(2)}]`
                          } ${l.text}`,
                        )
                        .join('  |  ')
                    : '（本次画面未读取到任何中文文字）'}
                </div>
              </div>
            )}
          </div>

          <div className="site-card">
            <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
              悬浮窗停靠位置（支持自由拖动 · 默认靠右避开战绩与延迟）
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.45 }}>
              当前位置：
              <strong style={{ color: '#5eead4' }}>
                {state.overlayPosition?.mode === 'left'
                  ? '靠左停靠'
                  : state.overlayPosition?.mode === 'custom'
                    ? `自定义拖动 (${state.overlayPosition.x ?? 0}, ${state.overlayPosition.y ?? 0})`
                    : '靠右停靠（推荐）'}
              </strong>
              。你也可以直接按住游戏内悬浮窗左上角的 <strong>⋮⋮</strong> 拖动到任意位置并自动记住。
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`mini-btn ${(state.overlayPosition?.mode ?? 'right') === 'right' ? 'active' : ''}`}
                style={{ padding: '6px 12px', fontSize: 12 }}
                onClick={() => void onSetOverlayPosition({ mode: 'right' })}
              >
                靠右显示（避开战绩/延迟）
              </button>
              <button
                type="button"
                className={`mini-btn ${state.overlayPosition?.mode === 'left' ? 'active' : ''}`}
                style={{ padding: '6px 12px', fontSize: 12 }}
                onClick={() => void onSetOverlayPosition({ mode: 'left' })}
              >
                靠左显示
              </button>
            </div>
          </div>

          <div className="site-card">
            <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Keyboard size={14} color="#c8aa6e" />
              自定义全局快捷键（已禁用 F1–F12，绝不切镜头）
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.45 }}>
              为避免与《英雄联盟》F 区镜头切换和技能按键冲突，仅允许 <strong>Alt / Ctrl+Shift</strong> 组合键（也可直接点击左上角悬浮窗上的「◀ / ▶」和「识图」按钮，无需任何热键）。
            </div>

            <div className="hk-list">
              {renderHotkeyRow('手动识别海克斯', 'scanAugments', SCAN_PRESETS)}
              {renderHotkeyRow('切换左上角流派', 'cycleBuild', BUILD_PRESETS)}
              {renderHotkeyRow('显隐左上角悬浮窗', 'toggleOverlay', OVERLAY_PRESETS)}
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="primary-btn"
                style={{ flex: 1, padding: '7px 12px', fontSize: 12 }}
                disabled={savingHk}
                onClick={() => void handleSaveHotkeys()}
              >
                {savingHk ? '保存中...' : '保存并立即生效'}
              </button>
              <button
                type="button"
                className="secondary-btn"
                style={{ padding: '7px 10px', fontSize: 12 }}
                disabled={savingHk}
                onClick={() => void handleResetHotkeys()}
              >
                <RotateCcw size={12} />
                恢复默认
              </button>
            </div>

            {hkMessage && <div style={{ fontSize: 12, color: '#5eead4', lineHeight: 1.4 }}>{hkMessage}</div>}
            {hkError && <div style={{ fontSize: 12, color: '#fca5a5', lineHeight: 1.4 }}>{hkError}</div>}
          </div>

          {isWin && !ocrStatus.ready && (
            <div className="site-card">
              <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
                缺少中文 OCR 组件修复方案
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className="primary-btn"
                  style={{ flex: 1 }}
                  disabled={ocrStatus.installing}
                  onClick={() => void handleInstall()}
                >
                  <ShieldCheck size={16} />
                  {ocrStatus.installing ? '正在拉起管理员授权...' : '一键管理员安装中文 OCR 组件'}
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={ocrStatus.checking}
                  onClick={() => void onCheckOcrEnv()}
                >
                  安装后点此重新检测
                </button>
              </div>
              {installNotice && (
                <div style={{ fontSize: 12, color: '#5eead4', lineHeight: 1.5 }}>{installNotice}</div>
              )}

              <div style={{ fontSize: 12, fontWeight: 700, color: '#f0e6d2', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Terminal size={13} color="#c8aa6e" />
                或复制命令在管理员 PowerShell 运行：
              </div>
              <div className="ocr-cmd-box">
                <code>{ocrStatus.installCommand}</code>
                <button type="button" className="mini-btn active" onClick={() => void copyCommand()}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? '已复制' : '复制命令'}
                </button>
              </div>

              <ol className="ocr-step-list">
                <li>打开 Windows 「设置」→「时间和语言」→「语言和区域」</li>
                <li>找到「中文(简体，中国)」，点击右侧「···」→「语言选项」</li>
                <li>下滑找到「光学字符识别」，点击「下载」并等待完成即可</li>
              </ol>
            </div>
          )}

          <div className="site-card">
            <div className="ocr-status-top">
              <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2', display: 'flex', alignItems: 'center', gap: 6 }}>
                <FileText size={14} color="#0ac8b9" />
                运行日志记录与一键导出（自动脱敏账号凭证）
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={logsLoading}
                  onClick={() => void loadLogs()}
                  title="刷新最近日志"
                >
                  <RefreshCw size={11} />
                  刷新
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => void clearLogs()}
                  title="清空日志"
                >
                  <Trash2 size={11} />
                  清空
                </button>
              </div>
            </div>

            {logFilePath && (
              <div style={{ fontSize: 11, color: '#94a3b8', wordBreak: 'break-all' }}>
                本地持久化路径：{logFilePath}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="primary-btn"
                style={{ flex: 1, padding: '7px 12px', fontSize: 12 }}
                onClick={() => void exportLogFile()}
              >
                <Download size={14} />
                导出运行日志 (.log)
              </button>
              <button
                type="button"
                className="secondary-btn"
                style={{ padding: '7px 12px', fontSize: 12 }}
                onClick={() => void copyFullLogs()}
              >
                {logsCopied ? <Check size={13} /> : <Copy size={13} />}
                {logsCopied ? '已复制完整日志' : '复制完整日志'}
              </button>
            </div>

            {logNotice && (
              <div style={{ fontSize: 11, color: '#5eead4', lineHeight: 1.45, wordBreak: 'break-all' }}>
                {logNotice}
              </div>
            )}

            <div className="diag-log-preview">
              {logEntries.length > 0
                ? logEntries.slice(-60).join('\n')
                : '暂无日志（进入对局或触发识图后点击「刷新」查看）'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
