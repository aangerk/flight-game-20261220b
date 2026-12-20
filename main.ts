// Cinderline Skimmer — hand-in program (Node 22, standard library only).
//
// The game is the static site under game/ (Canvas 2D + ES modules, no
// library, no network request) and its four screenshots under screenshots/.
// This program preflights both, copies them to /output (MAKEFUN_OUTPUT_DIR
// outside the grader) and writes /output/dossier.json with buildDossier
// from the vendored make.fun library, so the dossier the judge reads is
// byte-for-byte the one the gate rebuilds. Two runs write identical bytes:
// nothing here reads a clock, a random source or the network.
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps: 160 KiB of dossier source text, at most 4 screenshots
// of at most 256 KiB, game/ within 993 entries / 48 MiB / 1000-byte paths.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function fail(message: string): never {
  console.error(`main.ts: ${message}`);
  process.exit(1);
}

// Preflight with plain-language refusals, so a local run says exactly what
// to fix instead of surfacing a bare library error.
const gameDir = join(here, 'game');
if (!existsSync(join(gameDir, 'index.html')))
  fail('game/index.html is missing — the page a browser opens must sit at game/ root.');

const shotsDir = join(here, 'screenshots');
const shots = existsSync(shotsDir)
  ? readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort()
  : [];
if (shots.length < 3 || shots.length > 4)
  fail(`screenshots/ holds ${shots.length} images; the bounty wants 3 or 4 (first by name is the cover).`);
for (const name of shots) {
  const bytes = statSync(join(shotsDir, name)).size;
  if (bytes > 262144) fail(`screenshots/${name} is ${bytes} bytes, over the 256 KiB cap.`);
  if (!/\.(png|jpe?g)$/i.test(name)) fail(`screenshots/${name} is not a PNG or JPEG.`);
}

mkdirSync(out, { recursive: true });
cpSync(gameDir, join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
cpSync(shotsDir, join(out, 'screenshots'), { recursive: true });

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(
    `Cinderline Skimmer handed in: game/ + ${shots.length} screenshots copied, ` +
    `dossier.json ${dossier.length} bytes.`,
  );
} catch (err) {
  if (err instanceof DossierError) fail(`buildDossier refuses this entry: ${err.message}`);
  throw err;
}
