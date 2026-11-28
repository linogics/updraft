// Renders docs/diagrams/*.d2 to SVG next to each source, with the pinned d2 image (TALA layout).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'diagrams');
const image = 'terrastruct/d2:v0.10.0';
const sources = readdirSync(dir).filter((f) => f.endsWith('.d2'));
let failed = 0;

for (const src of sources) {
  const out = src.replace(/\.d2$/, '.svg');
  const args = ['run', '--rm', '-u', `${process.getuid()}:${process.getgid()}`, '-v', `${dir}:/d`, '-w', '/d', image];
  args.push('--layout', 'tala', '--theme', '0', '--dark-theme', '200', '--pad', '20', src, out);
  const r = spawnSync('docker', args, { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`Failed to render ${src}`);
    failed++;
  }
}

process.exit(failed ? 1 : 0);
