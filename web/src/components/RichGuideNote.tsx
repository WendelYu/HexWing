import { Fragment } from 'react';

export type RichNoteToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'item'; name: string; url: string };

const TOKEN_RE = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*/g;

/**
 * Safely parses CCHappy markdown gameplay notes (inline item images `![装备:xxx](url)` and `**bold**`)
 * into structured tokens so raw URLs never leak into the UI.
 */
export function parseRichGuideNote(raw: string): RichNoteToken[][] {
  if (!raw) return [];
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  return lines.map((line) => {
    const tokens: RichNoteToken[] = [];
    let lastIndex = 0;
    TOKEN_RE.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = TOKEN_RE.exec(line)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({ type: 'text', value: line.slice(lastIndex, match.index) });
      }
      if (match[2]) {
        const rawLabel = (match[1] || '').replace(/^装备\s*[:：]\s*/, '').trim();
        tokens.push({
          type: 'item',
          name: rawLabel || '装备',
          url: match[2],
        });
      } else if (match[3]) {
        tokens.push({ type: 'bold', value: match[3].trim() });
      }
      lastIndex = TOKEN_RE.lastIndex;
    }

    if (lastIndex < line.length) {
      tokens.push({ type: 'text', value: line.slice(lastIndex) });
    }
    return tokens;
  });
}

interface RichGuideNoteProps {
  text: string;
  className?: string;
}

export function RichGuideNote({ text, className = 'rgn-body' }: RichGuideNoteProps) {
  const paragraphs = parseRichGuideNote(text);
  if (paragraphs.length === 0) return null;

  return (
    <div className={className}>
      {paragraphs.map((tokens, pIdx) => (
        <div key={pIdx} className="rgn-line">
          {tokens.map((tok, tIdx) => {
            if (tok.type === 'item') {
              return (
                <span key={tIdx} className="rgn-item-pill" title={tok.name}>
                  <img src={tok.url} alt={tok.name} loading="lazy" />
                  <span>{tok.name}</span>
                </span>
              );
            }
            if (tok.type === 'bold') {
              return (
                <strong key={tIdx} className="rgn-strong">
                  {tok.value}
                </strong>
              );
            }
            return <Fragment key={tIdx}>{tok.value}</Fragment>;
          })}
        </div>
      ))}
    </div>
  );
}
