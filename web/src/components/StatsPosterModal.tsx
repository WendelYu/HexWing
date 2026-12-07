import { Check, Copy, Download, Loader2, Palette, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChampionInfo, SummonerProfilePayload } from '../../../shared/types';
import {
  copyPosterCanvasToClipboard,
  downloadPosterCanvasPng,
  type PosterTheme,
  renderStatsPosterCanvas,
} from '../utils/statsPoster';
import { emitToast } from './ToastHost';

interface StatsPosterModalProps {
  profile: SummonerProfilePayload;
  championMap: Map<number, ChampionInfo>;
  ddragonVersion: string;
  onClose: () => void;
}

export function StatsPosterModal({
  profile,
  championMap,
  ddragonVersion,
  onClose,
}: StatsPosterModalProps) {
  const [theme, setTheme] = useState<PosterTheme>('parchment');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [rendering, setRendering] = useState(true);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);
    void renderStatsPosterCanvas(profile, championMap, ddragonVersion, theme).then((canvas) => {
      if (cancelled || !canvas) {
        if (!cancelled) setRendering(false);
        return;
      }
      canvasRef.current = canvas;
      setPreviewUrl(canvas.toDataURL('image/png'));
      setRendering(false);
    });
    return () => {
      cancelled = true;
    };
  }, [profile, championMap, ddragonVersion, theme]);

  const handleCopy = async () => {
    if (!canvasRef.current) return;
    try {
      const ok = await copyPosterCanvasToClipboard(canvasRef.current);
      if (ok) {
        setCopied(true);
        emitToast('高清战绩卡已复制到剪贴板，可在微信 / QQ 直接 Ctrl+V 粘贴发送！', 'success');
        window.setTimeout(() => setCopied(false), 2200);
      } else {
        emitToast('当前浏览器限制剪贴板写入，已为你触发本地保存', 'gold');
        downloadPosterCanvasPng(canvasRef.current, profile.summoner?.gameName || '召唤师');
      }
    } catch {
      downloadPosterCanvasPng(canvasRef.current, profile.summoner?.gameName || '召唤师');
      emitToast('已保存高清战绩卡 PNG 到本地', 'gold');
    }
  };

  const handleSave = () => {
    if (!canvasRef.current) return;
    downloadPosterCanvasPng(canvasRef.current, profile.summoner?.gameName || '召唤师');
    emitToast('2x 超清战绩卡 (PNG) 已保存到下载目录', 'gold');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet poster-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={17} color="#c8aa6e" />
            <h3 className="modal-title">海斗隐藏分 & 战绩分享卡</h3>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="poster-theme-switch">
              <Palette size={13} color="#94a3b8" />
              <button
                type="button"
                className={`mini-btn ${theme === 'parchment' ? 'active' : ''}`}
                onClick={() => setTheme('parchment')}
              >
                典雅宣纸金
              </button>
              <button
                type="button"
                className={`mini-btn ${theme === 'obsidian' ? 'active' : ''}`}
                onClick={() => setTheme('obsidian')}
              >
                暗夜黑金
              </button>
            </div>

            <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="poster-preview-stage">
          {rendering && !previewUrl ? (
            <div className="poster-loading">
              <Loader2 size={24} className="spin" color="#c8aa6e" />
              <span>正在合成 2x 超清海斗战绩卡（含英雄原画与装备图标）...</span>
            </div>
          ) : (
            <img
              className="poster-preview-img"
              src={previewUrl}
              alt="HexWing 海斗战绩卡预览"
            />
          )}
        </div>

        <div className="poster-modal-footer">
          <span className="poster-footer-tip">
            支持一键复制高清图片后直接在微信、QQ、KOOK 或 Discord 聊天框粘贴发送
          </span>
          <div className="poster-footer-btns">
            <button
              type="button"
              className="primary-btn"
              disabled={rendering || !previewUrl}
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? '已复制到剪贴板' : '一键复制战绩卡'}
            </button>
            <button
              type="button"
              className="secondary-btn"
              disabled={rendering || !previewUrl}
              onClick={handleSave}
            >
              <Download size={15} />
              保存高清图片 (PNG)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
