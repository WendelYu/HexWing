import { ExternalLink, RefreshCw } from 'lucide-react';
import type { SiteConfig } from '../../../shared/types';

interface SiteTabsProps {
  sites: SiteConfig[];
  activeSite: SiteConfig | null;
  resolvedUrl: string | null;
  onSelectSite: (id: string) => void;
  onReloadIframe?: () => void;
}

export function SiteTabs({
  sites,
  activeSite,
  resolvedUrl,
  onSelectSite,
  onReloadIframe,
}: SiteTabsProps) {
  if (sites.length === 0) return null;

  return (
    <div className="site-tabs-bar">
      <div className="site-tabs-scroll">
        {sites.map((site) => {
          const isActive = activeSite?.id === site.id;
          return (
            <button
              key={site.id}
              type="button"
              className={`site-pill ${isActive ? 'active' : ''}`}
              onClick={() => onSelectSite(site.id)}
            >
              <span>{site.name}</span>
              <span className="site-mode-tag">
                {site.mode === 'external' ? '外链' : site.mode === 'native' ? '双核极速' : ''}
              </span>
            </button>
          );
        })}
      </div>

      {activeSite?.mode === 'iframe' && onReloadIframe && (
        <button
          type="button"
          className="icon-btn"
          onClick={onReloadIframe}
          title="刷新当前嵌入页面"
        >
          <RefreshCw size={15} />
        </button>
      )}

      {resolvedUrl && (
        <a
          className="icon-btn"
          href={resolvedUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="在浏览器新窗口打开"
        >
          <ExternalLink size={15} />
        </a>
      )}
    </div>
  );
}
