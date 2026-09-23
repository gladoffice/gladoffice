/** Build every shipped icon from the single vector master. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const work = mkdtempSync(join(tmpdir(), 'gladoffice-pdf-icons-'));
try {
  const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  execFileSync(pnpm, ['tauri', 'icon', 'public/favicon.svg', '--output', work], { stdio: 'inherit' });
  for (const file of readdirSync(work).filter((name) => /\.(png|ico|icns)$/.test(name))) {
    copyFileSync(join(work, file), join('src-tauri/icons', file));
  }
  execFileSync(pnpm, ['tauri', 'icon', 'public/favicon.svg', '--output', work, '--png', '128', '--png', '256', '--png', '512'], { stdio: 'inherit' });
  for (const size of [128, 256, 512]) copyFileSync(join(work, `${size}x${size}.png`), `public/icons/icon-${size}.png`);
  const master = readFileSync('public/favicon.svg', 'utf8');
  const body = master.slice(master.indexOf('>') + 1, master.lastIndexOf('</svg>'));
  const maskable = join(work, 'maskable.svg');
  writeFileSync(maskable, `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 64 64"><rect width="64" height="64" fill="#174be8"/><g transform="translate(6.4 6.4) scale(.8)">${body}</g></svg>`);
  execFileSync(pnpm, ['tauri', 'icon', maskable, '--output', work, '--png', '512'], { stdio: 'inherit' });
  copyFileSync(join(work, '512x512.png'), 'public/icons/icon-maskable-512.png');
} finally { rmSync(work, { recursive: true, force: true }); }
