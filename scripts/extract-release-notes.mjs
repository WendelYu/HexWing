import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const rawTag = (process.argv[2] || '').trim();
const tag = rawTag.startsWith('v') ? rawTag : rawTag ? `v${rawTag}` : '';

function extractFromChangelog(targetTag) {
  if (!targetTag) return null;
  const changelogPath = path.resolve(process.cwd(), 'CHANGELOG.md');
  let content = '';
  try {
    content = readFileSync(changelogPath, 'utf8');
  } catch {
    return null;
  }

  const escaped = targetTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headingRe = new RegExp(`^##\\s+${escaped}(?:\\s.*)?$`, 'm');
  const match = headingRe.exec(content);
  if (!match) return null;

  const start = match.index + match[0].length;
  const rest = content.slice(start);
  const nextHeading = /^##\s+/m.exec(rest);
  const section = (nextHeading ? rest.slice(0, nextHeading.index) : rest).trim();
  return section || null;
}

function buildFallbackFromGit(targetTag) {
  try {
    const prevTag = execSync(`git describe --tags --abbrev=0 "${targetTag}^"`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const log = execSync(`git log "${prevTag}..${targetTag}" --pretty=format:"- %s"`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (log) {
      return `### 更新内容\n\n${log}\n\n**完整变更对比**: https://github.com/WendelYu/HexWing/compare/${prevTag}...${targetTag}`;
    }
  } catch {
    // Fallback below.
  }
  return `### HexWing ${targetTag || '新版本'}\n\n- 常规功能更新与问题修复`;
}

const body = extractFromChangelog(tag) || buildFallbackFromGit(tag);
process.stdout.write(`${body.trim()}\n`);
