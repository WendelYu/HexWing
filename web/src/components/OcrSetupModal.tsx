import { Check, CheckCircle2, Copy, RefreshCw, ShieldCheck, Sparkles, Terminal, Wrench, X } from 'lucide-react';
import { useState } from 'react';
import type { LiveState } from '../../../shared/types';

interface OcrSetupModalProps {
  state: LiveState;
  onClose: () => void;
  onCheckOcrEnv: () => Promise<void>;
  onInstallOcrPack: () => Promise<{ started: boolean; message: string }>;
  onToggleAutoOcr: (enabled: boolean) => Promise<void>;
}

export function OcrSetupModal({
  state,
  onClose,
  onCheckOcrEnv,
  onInstallOcrPack,
  onToggleAutoOcr,
}: OcrSetupModalProps) {
  const [copied, setCopied] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);
  const { ocrStatus } = state;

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

  const isWin = ocrStatus.platform === 'win32';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">自动识别海克斯与中文 OCR 设置</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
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
                  对局中自动识别海克斯三选一（免快捷键）
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2, lineHeight: 1.45 }}>
                  仅进入对局后以极低优先级探测画面变化，不占 GPU、不掉帧；出现三选一或刷新卡片时自动弹出胜率推荐，选完自动收起。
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
          </div>

          {isWin && !ocrStatus.ready && (
            <div className="site-card">
              <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
                方案一：一键自动安装（推荐）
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

              <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Terminal size={14} color="#c8aa6e" />
                方案二：复制命令在管理员 PowerShell 运行
              </div>
              <div className="ocr-cmd-box">
                <code>{ocrStatus.installCommand}</code>
                <button type="button" className="mini-btn active" onClick={() => void copyCommand()}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? '已复制' : '复制命令'}
                </button>
              </div>

              <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2', marginTop: 4 }}>
                方案三：Windows 设置手动下载（无需命令，解决 0x800f0954）
              </div>
              <ol className="ocr-step-list">
                <li>打开 Windows 「设置」→「时间和语言」→「语言和区域」</li>
                <li>找到「中文(简体，中国)」，点击右侧「···」→「语言选项」</li>
                <li>下滑找到「光学字符识别」，点击「下载」并等待完成即可</li>
                <li>若找不到中文，先点击「添加语言」搜索「中文(简体，中国)」安装</li>
              </ol>
            </div>
          )}

          <div className="site-card">
            <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
              快捷键与无掉帧提示
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.6 }}>
              • 建议英雄联盟显示模式设为 <strong>无边框窗口</strong>（全屏独占无法直接被系统截取）。<br />
              • <strong>自动识别</strong>：对局中无需按键，弹出三选一约 1~2 秒自动识别并高亮最佳胜率选项。<br />
              • <strong>F2 / Alt+Q</strong>：立即手动识别一次；<strong>F3 / Alt+E</strong>：切换左上角流派出装；<strong>Alt+H</strong>：显隐左上角悬浮窗。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
