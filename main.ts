// DUSKLINE GRAND PRIX — hand-in entrypoint (root main.ts).
//
// Copies game/ and screenshots/ into the output directory and writes
// /output/dossier.json via buildDossier from vendor/makefun-game.ts.
// Node 22 stdlib only; runs as-is under `node main.ts` with no flags,
// no build and no install.
//
//   MAKEFUN_OUTPUT_DIR=/tmp/out-racing node main.ts
//
// The bounty's scorer runs this same vendor file, byte for byte, on what
// is handed in, and requires dossier.json to equal what buildDossier
// writes from the handed-in game/ and screenshots/ — so the dossier is
// always built from the COPIED output, never from the repo tree.

import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const REPO_ROOT = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(process.env.MAKEFUN_OUTPUT_DIR || '/output');

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
} as const;

function countTree(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = countTree(p);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += statSync(p).size;
    }
  }
  return { files, bytes };
}

function main(): void {
  const gameDir = join(REPO_ROOT, 'game');
  const shotsDir = join(REPO_ROOT, 'screenshots');
  if (!existsSync(gameDir)) throw new Error(`missing game/ in ${REPO_ROOT}`);
  if (!existsSync(shotsDir)) throw new Error(`missing screenshots/ in ${REPO_ROOT}`);

  // Never let the output directory be the repo itself (or inside it):
  // the clean-output step below deletes it first.
  const outRel = OUT_DIR === REPO_ROOT || OUT_DIR.startsWith(REPO_ROOT + '/');
  if (outRel) throw new Error(`refusing to use output dir inside the repo: ${OUT_DIR}`);

  // Start from a clean output directory so stale files from an earlier
  // build can never leak into the hand-in. Clear only the entries inside
  // it, never the directory itself: the grader mounts the output
  // directory (root-owned), so removing it throws EPERM and fails the run.
  if (existsSync(OUT_DIR)) {
    for (const entry of readdirSync(OUT_DIR)) {
      rmSync(join(OUT_DIR, entry), { recursive: true, force: true });
    }
  } else {
    mkdirSync(OUT_DIR, { recursive: true });
  }

  cpSync(gameDir, join(OUT_DIR, 'game'), { recursive: true });
  cpSync(shotsDir, join(OUT_DIR, 'screenshots'), { recursive: true });

  // The copied files keep the repo's read-only modes (0444/0555 in the
  // grader's /bot). Make the output copies plainly readable (0644/0755):
  // the grader reads them as another user, and a later run must be able
  // to clear them again.
  const makeWritable = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) {
        chmodSync(p, 0o755);
        makeWritable(p);
      } else if (entry.isFile()) {
        chmodSync(p, 0o644);
      }
    }
  };
  chmodSync(join(OUT_DIR, 'game'), 0o755);
  chmodSync(join(OUT_DIR, 'screenshots'), 0o755);
  makeWritable(join(OUT_DIR, 'game'));
  makeWritable(join(OUT_DIR, 'screenshots'));

  const game = countTree(join(OUT_DIR, 'game'));
  const shots = countTree(join(OUT_DIR, 'screenshots'));
  console.log(`copied game/: ${game.files} files, ${game.bytes} bytes`);
  console.log(`copied screenshots/: ${shots.files} files, ${shots.bytes} bytes`);

  const dossier = buildDossier(OUT_DIR, CAPS);
  writeFileSync(join(OUT_DIR, 'dossier.json'), dossier);
  // The grader reads the output as another user: pin the dossier's mode
  // explicitly instead of trusting the process umask.
  chmodSync(join(OUT_DIR, 'dossier.json'), 0o644);
  console.log(`wrote dossier.json: ${dossier.length} bytes -> ${OUT_DIR}`);

  // Verify the hand-in before reporting success:
  //  - the entrypoint made it into the output,
  //  - every screenshot fits the caps,
  //  - rebuilding the dossier from the output reproduces the exact bytes
  //    just written (the scorer requires this equality).
  if (!existsSync(join(OUT_DIR, 'game', 'index.html'))) {
    throw new Error('verification failed: game/index.html missing from output');
  }
  for (const entry of readdirSync(join(OUT_DIR, 'screenshots'), { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const size = statSync(join(OUT_DIR, 'screenshots', entry.name)).size;
    if (size > CAPS.screenshots.max_bytes) {
      throw new Error(`verification failed: screenshot ${entry.name} is ${size} bytes (cap ${CAPS.screenshots.max_bytes})`);
    }
  }
  const rebuilt = buildDossier(OUT_DIR, CAPS);
  if (!Buffer.from(rebuilt).equals(Buffer.from(dossier))) {
    throw new Error('verification failed: rebuilt dossier differs from dossier.json');
  }
  console.log('verified: dossier reproduces byte-for-byte from the output tree');
  console.log(`hand-in ready: ${game.files} game files + ${shots.files} screenshots -> ${OUT_DIR}`);
}

main();
