import { appendFile, mkdir, readFile, rename, stat, truncate } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

const MAX_RING_LINES = 800;
const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_EXPORT_TAIL_BYTES = 400 * 1024;

export function redactSecrets(input: string): string {
  return input
    .replace(/(--remoting-auth-token=["']?)([A-Za-z0-9_-]+)/gi, '$1[REDACTED]')
    .replace(/(Authorization:\s*Basic\s+|Basic\s+)([A-Za-z0-9+/=]{8,})/gi, '$1[REDACTED]')
    .replace(/(riot:)([^@\s]+)(@127\.0\.0\.1)/gi, '$1[REDACTED]$3');
}

function formatLocalTimestamp(date = new Date()): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
  );
}

export class DiagnosticLogger {
  private logDir = '';
  private logFilePath = '';
  private ring: string[] = [];
  private meta: Record<string, unknown> = {};
  private writeChain: Promise<void> = Promise.resolve();
  private pendingBytes = 0;

  init(dataDir?: string, meta: Record<string, unknown> = {}): void {
    const resolvedDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.logDir = path.join(resolvedDir, 'logs');
    this.logFilePath = path.join(this.logDir, 'hexwing.log');
    this.meta = {
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
      nodeVersion: process.version,
      ...meta,
    };

    this.enqueueFileOp(async () => {
      await mkdir(this.logDir, { recursive: true });
      try {
        const st = await stat(this.logFilePath);
        this.pendingBytes = st.size;
      } catch {
        this.pendingBytes = 0;
      }
    });

    this.info('Boot', '诊断日志器已初始化', {
      logFilePath: this.logFilePath,
      ...this.meta,
    });
  }

  getLogFilePath(): string {
    return this.logFilePath;
  }

  getMeta(): Record<string, unknown> {
    return { ...this.meta };
  }

  private enqueueFileOp(fn: () => Promise<void>): void {
    if (!this.logFilePath) return;
    this.writeChain = this.writeChain
      .then(fn)
      .catch(() => {
        // Logging must never crash or stall the application.
      });
  }

  log(level: LogLevel, category: string, message: string, details?: unknown): void {
    const ts = formatLocalTimestamp();
    let suffix = '';
    if (details !== undefined) {
      try {
        suffix = ` ${JSON.stringify(details)}`;
      } catch {
        suffix = ` ${String(details)}`;
      }
    }

    const rawLine = `[${ts}] [${level}] [${category}] ${message}${suffix}`;
    const safeLine = redactSecrets(rawLine);

    this.ring.push(safeLine);
    if (this.ring.length > MAX_RING_LINES) {
      this.ring.splice(0, this.ring.length - MAX_RING_LINES);
    }

    if (!this.logFilePath) return;

    this.enqueueFileOp(async () => {
      await mkdir(this.logDir, { recursive: true });
      const payload = `${safeLine}\n`;
      this.pendingBytes += Buffer.byteLength(payload, 'utf8');
      if (this.pendingBytes > MAX_LOG_BYTES) {
        try {
          await rename(this.logFilePath, `${this.logFilePath}.1`);
        } catch {
          // Ignore rotation failure if target locked.
        }
        this.pendingBytes = Buffer.byteLength(payload, 'utf8');
      }
      await appendFile(this.logFilePath, payload, 'utf8');
    });
  }

  info(category: string, message: string, details?: unknown): void {
    this.log('INFO', category, message, details);
  }

  warn(category: string, message: string, details?: unknown): void {
    this.log('WARN', category, message, details);
  }

  error(category: string, message: string, details?: unknown): void {
    this.log('ERROR', category, message, details);
  }

  getRecent(limit = 200): string[] {
    const clamped = Math.max(1, Math.min(MAX_RING_LINES, Math.floor(limit)));
    return this.ring.slice(-clamped);
  }

  async flush(): Promise<void> {
    await this.writeChain;
  }

  async clear(): Promise<void> {
    this.ring = [];
    this.pendingBytes = 0;
    if (!this.logFilePath) return;
    this.enqueueFileOp(async () => {
      await truncate(this.logFilePath, 0).catch(() => undefined);
    });
    await this.writeChain;
  }

  async buildExportText(snapshot: Record<string, unknown>): Promise<string> {
    await this.flush();

    let fileTail = '';
    if (this.logFilePath) {
      try {
        const content = await readFile(this.logFilePath, 'utf8');
        if (Buffer.byteLength(content, 'utf8') > MAX_EXPORT_TAIL_BYTES) {
          const lines = content.split(/\r?\n/);
          const kept: string[] = [];
          let total = 0;
          for (let i = lines.length - 1; i >= 0; i--) {
            const line = lines[i];
            const len = Buffer.byteLength(line, 'utf8') + 1;
            if (total + len > MAX_EXPORT_TAIL_BYTES) break;
            kept.push(line);
            total += len;
          }
          fileTail = kept.reverse().join('\n');
        } else {
          fileTail = content;
        }
      } catch {
        fileTail = '';
      }
    }

    const logBody = (fileTail.trim() ? fileTail.trim() : this.ring.join('\n')) || '（暂无日志记录）';
    const header = [
      '================================================================',
      'HexWing 诊断日志导出',
      `导出时间: ${formatLocalTimestamp()}`,
      `运行环境: ${JSON.stringify(this.meta)}`,
      `日志文件: ${this.logFilePath || '(内存模式)'}`,
      '================================================================',
      '',
      '--- 当前实时状态快照 (LiveState) ---',
      redactSecrets(JSON.stringify(snapshot, null, 2)),
      '',
      '--- 运行时日志明细 (最近记录，已自动脱敏凭证) ---',
      redactSecrets(logBody),
      '',
    ].join('\n');

    return header;
  }
}

export const diagLogger = new DiagnosticLogger();
