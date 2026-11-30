import { Check, Copy, X } from 'lucide-react';
import { useState } from 'react';
import type { NetworkInfo } from '../../../shared/types';

interface QrModalProps {
  network: NetworkInfo | null;
  onClose: () => void;
}

export function QrModal({ network, onClose }: QrModalProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable on insecure HTTP origins; select fallback not needed.
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">HexWing · 手机扫码同步副屏</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          {network ? (
            <div className="qr-wrap">
              <img className="qr-img" src={network.qrDataUrl} alt="局域网访问二维码" />
              <div className="url-box" style={{ width: '100%', textAlign: 'center' }}>
                {network.primaryUrl}
              </div>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void handleCopy(network.primaryUrl)}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? '已复制链接' : '复制局域网地址'}
              </button>
              <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.6, width: '100%' }}>
                <div>1. 确保手机与电脑连接同一个路由器 Wi-Fi。</div>
                <div>2. 在手机浏览器打开后，可点击「添加到主屏幕」作为全屏副屏 App 使用。</div>
                <div>3. 点击顶部太阳图标可开启屏幕常亮（部分浏览器仅在 HTTPS 或添加到桌面后支持）。</div>
              </div>
            </div>
          ) : (
            <p style={{ margin: 0, fontSize: 13, color: '#94a3b8' }}>正在获取局域网地址...</p>
          )}
        </div>
      </div>
    </div>
  );
}
