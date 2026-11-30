import { ExternalLink } from 'lucide-react';
import type { SiteConfig } from '../../../shared/types';

interface SiteTabsProps {
  sites: SiteConfig[];
  activeSite: SiteConfig | null;
  resolvedUrl: string | null;
  onSelectSite: (id: string) => void;
}

export function SiteTabs({ sites, activeSite, resolvedUrl, onSelectSite }: SiteTabsProps) {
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
                {site.mode === 'external' ? '外链' : site.mode === 'native' ? '原生' : ''}
              </span>
            </button>
          );
        })}
      </div>

      {resolvedUrl && (
        <a
          className="icon-btn"
          href={resolvedUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="在手机浏览器新窗口打开"
        >
          <ExternalLink size={16} />
        </a>
      )}
    </div>
  );
}
