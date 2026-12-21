import fs from 'node:fs';
import path from 'node:path';

// Development helpers: they make the mocked SMS and email codes easy to see, apart from the request logs.
// Everything here does nothing unless NODE_ENV is "development". Production and tests never print or save codes.
const on = () => (process.env.NODE_ENV ?? 'development') === 'development';
const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: string, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);

export const DEV_CODES_FILE = path.resolve(process.cwd(), 'dev-codes.log');

const visible = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '').length; // colour codes take no space on screen

function box(lines: string[], tint: string): string {
  const width = Math.max(...lines.map(visible)) + 2;
  const bar = '─'.repeat(width);
  const row = (l: string) => paint(tint, '│') + ' ' + l + ' '.repeat(width - 1 - visible(l)) + paint(tint, '│');
  return ['', paint(tint, `┌${bar}┐`), ...lines.map(row), paint(tint, `└${bar}┘`), ''].join('\n');
}

/** A mocked SMS or email that holds a code: shown in a clear box and saved to dev-codes.log (newest at the bottom). */
export function devCode(m: { channel: 'EMAIL' | 'SMS'; to: string; code?: string; what: string }): void {
  if (!on()) return;
  const time = new Date().toLocaleTimeString('en-GB');
  console.log(
    box(
      [
        paint('1;42;30', ` DEV ${m.channel} CODE `) + paint('2', `  ${time}  (not really sent)`),
        '',
        `  Code:  ${paint('1;33', m.code ?? '(none in this message)')}`,
        `  To:    ${m.to}`,
        `  For:   ${m.what}`,
      ],
      '32',
    ),
  );
  try {
    fs.appendFileSync(DEV_CODES_FILE, `[${time}] ${m.channel} to ${m.to} | code ${m.code ?? '-'} | ${m.what}\n`);
  } catch {
    /* the file is only a convenience */
  }
}

/** Why no code was sent (for example the email has no verified account). Development only. */
export function devNote(title: string, reason: string): void {
  if (!on()) return;
  console.log(box([paint('1;43;30', ` DEV NOTE `) + '  ' + title, '', `  ${reason}`], '33'));
}
