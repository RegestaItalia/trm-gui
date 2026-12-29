import type { CSSProperties, ReactNode } from 'react';

interface AnsiStyle {
  color?: string;
  backgroundColor?: string;
  fontWeight?: CSSProperties['fontWeight'];
  fontStyle?: CSSProperties['fontStyle'];
  textDecorationLine?: CSSProperties['textDecorationLine'];
  opacity?: number;
}

const ANSI_PATTERN = /\x1b\[([0-9;]*)m/g;
const VISIBLE_ESCAPE_PATTERN = /\u241b/g;

function normalizeAnsi(text: string): string {
  return text.replace(VISIBLE_ESCAPE_PATTERN, '\x1b');
}

const COLORS: Record<number, string> = {
  30: '#1f2937',
  31: '#dc2626',
  32: '#16a34a',
  33: '#d97706',
  34: '#2563eb',
  35: '#9333ea',
  36: '#0891b2',
  37: '#e5e7eb',
  90: '#6b7280',
  91: '#ef4444',
  92: '#22c55e',
  93: '#f59e0b',
  94: '#3b82f6',
  95: '#a855f7',
  96: '#06b6d4',
  97: '#f9fafb',
};

const BACKGROUND_COLORS: Record<number, string> = {
  40: '#1f2937',
  41: '#dc2626',
  42: '#16a34a',
  43: '#d97706',
  44: '#2563eb',
  45: '#9333ea',
  46: '#0891b2',
  47: '#e5e7eb',
  100: '#6b7280',
  101: '#ef4444',
  102: '#22c55e',
  103: '#f59e0b',
  104: '#3b82f6',
  105: '#a855f7',
  106: '#06b6d4',
  107: '#f9fafb',
};

function applyAnsiCode(style: AnsiStyle, code: number): AnsiStyle {
  if (code === 0) return {};
  if (code === 1) return { ...style, fontWeight: 700 };
  if (code === 2) return { ...style, opacity: 0.72 };
  if (code === 3) return { ...style, fontStyle: 'italic' };
  if (code === 4) return { ...style, textDecorationLine: 'underline' };
  if (code === 22) {
    const { fontWeight, opacity, ...next } = style;
    return next;
  }
  if (code === 23) {
    const { fontStyle, ...next } = style;
    return next;
  }
  if (code === 24) {
    const { textDecorationLine, ...next } = style;
    return next;
  }
  if (code === 39) {
    const { color, ...next } = style;
    return next;
  }
  if (code === 49) {
    const { backgroundColor, ...next } = style;
    return next;
  }
  if (COLORS[code]) return { ...style, color: COLORS[code] };
  if (BACKGROUND_COLORS[code]) return { ...style, backgroundColor: BACKGROUND_COLORS[code] };
  return style;
}

function ansi256ToHex(value: number): string {
  if (value < 16) return COLORS[value >= 8 ? value + 82 : value + 30] || '#6b7280';
  if (value >= 232) {
    const level = 8 + (value - 232) * 10;
    return `rgb(${level}, ${level}, ${level})`;
  }
  const color = value - 16;
  const r = Math.floor(color / 36);
  const g = Math.floor((color % 36) / 6);
  const b = color % 6;
  const channel = (part: number) => part === 0 ? 0 : 55 + part * 40;
  return `rgb(${channel(r)}, ${channel(g)}, ${channel(b)})`;
}

function applyAnsiCodes(style: AnsiStyle, codes: number[]): AnsiStyle {
  let next = style;
  for (let index = 0; index < codes.length; index += 1) {
    const code = codes[index];
    if ((code === 38 || code === 48) && codes[index + 1] === 5 && Number.isFinite(codes[index + 2])) {
      const color = ansi256ToHex(codes[index + 2]);
      next = code === 38 ? { ...next, color } : { ...next, backgroundColor: color };
      index += 2;
      continue;
    }
    if (
      (code === 38 || code === 48)
      && codes[index + 1] === 2
      && Number.isFinite(codes[index + 2])
      && Number.isFinite(codes[index + 3])
      && Number.isFinite(codes[index + 4])
    ) {
      const color = `rgb(${codes[index + 2]}, ${codes[index + 3]}, ${codes[index + 4]})`;
      next = code === 38 ? { ...next, color } : { ...next, backgroundColor: color };
      index += 4;
      continue;
    }
    next = applyAnsiCode(next, code);
  }
  return next;
}

function styleIsEmpty(style: AnsiStyle): boolean {
  return Object.keys(style).length === 0;
}

export function stripAnsi(text: string): string {
  return normalizeAnsi(text).replace(ANSI_PATTERN, '');
}

export function renderAnsi(text: string): ReactNode[] {
  const normalizedText = normalizeAnsi(text);
  const parts: ReactNode[] = [];
  let style: AnsiStyle = {};
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  ANSI_PATTERN.lastIndex = 0;

  while ((match = ANSI_PATTERN.exec(normalizedText)) !== null) {
    if (match.index > lastIndex) {
      const chunk = normalizedText.slice(lastIndex, match.index);
      parts.push(styleIsEmpty(style) ? chunk : <span key={parts.length} style={style}>{chunk}</span>);
    }
    const codes = match[1] ? match[1].split(';').map(Number) : [0];
    style = applyAnsiCodes(style, codes);
    lastIndex = ANSI_PATTERN.lastIndex;
  }

  if (lastIndex < normalizedText.length) {
    const chunk = normalizedText.slice(lastIndex);
    parts.push(styleIsEmpty(style) ? chunk : <span key={parts.length} style={style}>{chunk}</span>);
  }

  return parts;
}

export function AnsiText({ text }: { text?: string }): JSX.Element {
  return <>{text ? renderAnsi(text) : null}</>;
}
