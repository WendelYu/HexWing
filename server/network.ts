import os from 'node:os';
import QRCode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';
import type { NetworkInfo } from '../shared/types.js';

const VIRTUAL_IFACE_PATTERN = /(utun|docker|vmnet|vethernet|tailscale|vbox|loopback|bridge|awdl|llw)/i;

function scoreLanAddress(name: string, address: string): number {
  let score = 0;
  if (VIRTUAL_IFACE_PATTERN.test(name)) score -= 100;
  if (/^(en0|eth0|wlan0|wi-fi|wlan|以太网)/i.test(name)) score += 30;
  if (address.startsWith('192.168.')) score += 50;
  else if (address.startsWith('10.')) score += 40;
  else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) score += 35;
  return score;
}

export function getLanUrls(port: number): string[] {
  const ifaces = os.networkInterfaces();
  const candidates: Array<{ url: string; score: number }> = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        candidates.push({
          url: `http://${entry.address}:${port}`,
          score: scoreLanAddress(name, entry.address),
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const urls = candidates.map((c) => c.url);
  const localhostUrl = `http://127.0.0.1:${port}`;
  if (!urls.includes(localhostUrl)) {
    urls.push(localhostUrl);
  }
  return urls;
}

export async function getNetworkInfo(port: number): Promise<NetworkInfo> {
  const allUrls = getLanUrls(port);
  const primaryUrl = allUrls[0] || `http://127.0.0.1:${port}`;
  const qrDataUrl = await QRCode.toDataURL(primaryUrl, {
    margin: 2,
    width: 260,
    color: {
      dark: '#0b0f17',
      light: '#f8fafc',
    },
  });

  return {
    port,
    primaryUrl,
    allUrls,
    qrDataUrl,
  };
}

export function printTerminalQr(url: string): void {
  qrcodeTerminal.generate(url, { small: true });
}
