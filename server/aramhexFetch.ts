const DEFAULT_ARAMHEX_MIRRORS = [
  'https://cdn.jsdelivr.net/gh/czgreat/aramhex-data@main',
  'https://fastly.jsdelivr.net/gh/czgreat/aramhex-data@main',
  'https://raw.githubusercontent.com/czgreat/aramhex-data/main',
];

let preferredMirrorBase: string | null = null;

export function formatFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
  if (cause?.code) return `${err.message} (${cause.code})`;
  if (cause?.message && cause.message !== err.message) return `${err.message} (${cause.message})`;
  return err.message;
}

export function buildAramHexMirrorBases(envOverride = process.env.GITHUB_RAW_BASE): string[] {
  const ordered: string[] = [];
  const pushUnique = (raw?: string | null) => {
    const clean = (raw || '').trim().replace(/\/+$/, '');
    if (clean && !ordered.includes(clean)) ordered.push(clean);
  };
  pushUnique(envOverride);
  pushUnique(preferredMirrorBase);
  for (const base of DEFAULT_ARAMHEX_MIRRORS) {
    pushUnique(base);
  }
  return ordered;
}

export async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 10000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'HexWing/1.8.1',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches an AramHex dataset JSON file with automatic multi-mirror failover
 * (jsDelivr CDN -> Fastly jsDelivr -> GitHub Raw) so users in Mainland China
 * do not fail on direct raw.githubusercontent.com resets.
 */
export async function fetchAramHexJson<T>(
  relativePath: string,
  timeoutMs = 12000,
): Promise<{ data: T; baseUsed: string }> {
  const cleanRel = relativePath.replace(/^\/+/, '');
  const bases = buildAramHexMirrorBases();
  const errors: string[] = [];

  for (const base of bases) {
    const url = `${base}/${cleanRel}`;
    try {
      const data = await fetchJsonWithTimeout<T>(url, timeoutMs);
      preferredMirrorBase = base;
      return { data, baseUsed: base };
    } catch (err) {
      errors.push(`${new URL(base).host}: ${formatFetchError(err)}`);
    }
  }

  throw new Error(`所有镜像源均不可达 (${errors.join(' | ')})`);
}
