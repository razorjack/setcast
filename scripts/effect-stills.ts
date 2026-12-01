// Renders each effect over examples/demo at a quiet moment, through a breakdown, at a rewind and
// at a drop, in landscape and portrait, then tiles contact sheets. --art adds sheets over other
// images (copied into the project's out/ directory, never committed).
// Run: vp run effect-stills [--effect vhs] [--theme pirate] [--amount 1] [--with look=mono]
//   [--art path/to/art.jpg] [--out name]
//   (writes examples/demo/out/effects/)
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { basename, extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  effectRoutes,
  effects,
  resolveEffectConfig,
  type ResolvedProject,
} from '../packages/core/src/index.ts';
import { load, withWholeSet } from '../packages/cli/src/project.ts';
import { still, withRenderSession } from '../packages/renderer-browser/src/export/index.ts';

type Shot = { name: string; at: number; portrait?: boolean };
const SHOTS: Shot[] = [
  { name: 'quiet', at: 15 },
  { name: 'breakdown', at: 87 },
  { name: 'rewind', at: 108.4 },
  { name: 'drop', at: 110.4 },
  { name: 'quiet-portrait', at: 15, portrait: true },
  { name: 'drop-portrait', at: 110.4, portrait: true },
];
const ART_SHOTS = SHOTS.filter((shot) => shot.name === 'quiet' || shot.name === 'drop');

const { values } = parseArgs({
  options: {
    effect: { type: 'string', multiple: true },
    theme: { type: 'string', default: 'sterile-tech' },
    amount: { type: 'string' },
    art: { type: 'string', multiple: true },
    with: { type: 'string', multiple: true },
    out: { type: 'string' },
  },
});
const names = ['none', ...(values.effect ?? effects.names())];
const projectDir = resolve('examples/demo');
const outDir = join(projectDir, 'out/effects', values.out ?? values.theme);

await withRenderSession(async () => {
  const loaded = await load(projectDir, { theme: values.theme });
  const sheets = new Map<string, string[]>();
  const add = (sheet: string, file: string) =>
    sheets.set(sheet, [...(sheets.get(sheet) ?? []), file]);
  for (const name of names) {
    const project = await withWholeSet({ ...loaded, project: withEffect(loaded.project, name) });
    for (const shot of SHOTS) add(sheetOf(shot), await grab(project, name, shot));
    for (const art of values.art ?? []) {
      const background = await copyArt(art);
      for (const shot of ART_SHOTS)
        add(`art-${stemOf(art)}`, await grab({ ...project, background }, name, shot, stemOf(art)));
    }
    console.log(`effect-stills: ${name} → ${relative(process.cwd(), join(outDir, name))}`);
  }
  for (const [sheet, files] of sheets) tile(sheet, files);
});

/** The project with one effect at its defaults (or --amount), its routes after the theme's. */
function withEffect(project: ResolvedProject, name: string): ResolvedProject {
  if (name === 'none') return { ...project, effects: [] };
  const config = resolveEffectConfig({ name, ...settings() });
  return {
    ...project,
    effects: [config],
    modulation: [...project.modulation, ...effectRoutes([config])],
  };
}

/** --amount and each --with key=value, numbers and booleans as such. */
function settings(): Record<string, unknown> {
  const written: Record<string, unknown> = {};
  if (values.amount) written.amount = Number(values.amount);
  for (const setting of values.with ?? []) {
    const [key, text = ''] = setting.split('=');
    written[key!] = parseSetting(text);
  }
  return written;
}

function parseSetting(text: string): unknown {
  if (text === 'true' || text === 'false') return text === 'true';
  if (Number.isNaN(Number(text))) return text;
  return Number(text);
}

async function grab(project: ResolvedProject, effect: string, shot: Shot, art?: string) {
  const size = shot.portrait ? { width: 1080, height: 1920 } : {};
  const dir = join(outDir, effect);
  await mkdir(dir, { recursive: true });
  const out = join(dir, `${shot.name}${art ? `-${art}` : ''}.jpg`);
  await still({ ...project, ...size }, { projectDir, out, at: shot.at });
  return out;
}

/** Art from elsewhere, copied inside the project, which is all a renderer can serve. */
async function copyArt(art: string): Promise<string> {
  const dir = join(projectDir, 'out/effects/art');
  await mkdir(dir, { recursive: true });
  await copyFile(resolve(art), join(dir, basename(art)));
  return relative(projectDir, join(dir, basename(art)));
}

function stemOf(file: string): string {
  return basename(file, extname(file));
}

function sheetOf(shot: Shot): string {
  return shot.portrait ? 'portrait' : 'landscape';
}

/** One row per effect, the shots of the sheet left to right, in the order they rendered. */
function tile(sheet: string, files: string[]): void {
  if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status !== 0) return;
  const columns = files.length / names.length;
  const scale = sheet === 'portrait' ? 'scale=270:480' : 'scale=640:360';
  const inputs = files.flatMap((file) => ['-i', file]);
  const streams = files.map((_, index) => `[${index}:v]`).join('');
  const filter = `${streams}concat=n=${files.length}:v=1:a=0,${scale},tile=${columns}x${names.length}`;
  const out = join(outDir, `contact-${sheet}.jpg`);
  const args = ['-loglevel', 'error', '-y', ...inputs, '-filter_complex', filter, '-frames:v', '1'];
  spawnSync('ffmpeg', [...args, '-q:v', '3', out], { stdio: 'inherit' });
  console.log(`effect-stills: ${sheet} sheet → ${relative(process.cwd(), out)}`);
}
