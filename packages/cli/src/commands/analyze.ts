import { join } from 'node:path';
import {
  formatDuration,
  toSeconds,
  estimateBeatOffset,
  clamp,
  detectSections,
  estimateBpm,
  formatTime,
  SetcastError,
  summarizeEnvelope,
  type Envelope,
  type DraftAnnotation,
} from '@setcast/core';
import {
  draftAnnotationEntry,
  draftChanges,
  mergeDraftAnnotations,
  readEnvelope,
  type DraftChanges,
  type LoadedProject,
} from '@setcast/core/node';
import { stringify } from 'yaml';
import { load } from '../project.ts';
import { CONFIG_OPTION, parseCommandArgs, parseConfigFlag } from '../args.ts';
import {
  accent,
  bold,
  clearSpinnerOnError,
  dim,
  highlightYaml,
  intro,
  log,
  outro,
  formatPath,
  spinner,
  steel,
} from '../ui.ts';

export const help = `setcast analyze [dir] [--sensitivity 0.5] [--write] [--config file.yaml]

Reads the project audio and drafts drop and breakdown annotations from its bass energy, plus the tempo.
Drafts retain detected times; review them before accepting with --write.
  --sensitivity  0..1; higher splits the set into more sections (default 0.5)
  --write        add the drafted annotations, the tempo and its beatOffset to the configuration,
                 keeping what is there
  --config       a YAML file in <dir>, by name only, to read and write instead of setcast.yaml

Buildups follow musical intent rather than energy, so those stay yours to place.`;

/** Bar heights of the energy overview, quietest first. */
const LEVELS = '▁▂▃▄▅▆▇█';

interface AnalyzeOptions {
  dir: string;
  sensitivity: number;
  write: boolean;
  configFile: string | undefined;
}

interface AnalysisDraft {
  annotations: DraftAnnotation[];
  bpm: number | null;
  beatOffset: number | null;
  seconds: number;
  energy: Envelope;
}

export async function run(argv: string[]): Promise<void> {
  const options = parseOptions(argv);

  intro('analyze');
  const loaded = await load(options.dir, { configFile: options.configFile });
  const analysis = await analyzeProject(loaded, options.sensitivity);
  const configFile = loaded.configFile!;

  showAnalysis(analysis);
  if (analysis.annotations.length === 0 && !analysis.bpm) {
    outro('Nothing stood out. Raise --sensitivity, or write the annotations by hand.');
    return;
  }

  if (!options.write) {
    printDraft(analysis.annotations, draftChanges(loaded.config, analysis), configFile);
    return;
  }

  const { file, changes } = await mergeDraftAnnotations(loaded.dir, analysis, {
    configFile,
    durationSeconds: toSeconds(loaded.project.mix.duration),
  });
  if (changes.annotations.length === 0 && !changes.bpm) {
    outro(`${configFile} already has all of these.`);
    return;
  }
  showWrittenChanges(file, changes);
}

function parseOptions(argv: string[]): AnalyzeOptions {
  const { values, positionals } = parseCommandArgs(
    argv,
    { write: { type: 'boolean' }, sensitivity: { type: 'string' }, ...CONFIG_OPTION },
    help,
  );
  const sensitivity = values.sensitivity === undefined ? 0.5 : Number(values.sensitivity);
  if (!(sensitivity >= 0 && sensitivity <= 1)) {
    throw new SetcastError(
      `--sensitivity must be a number from 0 to 1, got "${values.sensitivity}"`,
      'Higher splits the set into more sections. The default is 0.5.',
    );
  }
  return {
    dir: positionals[0] ?? '.',
    sensitivity,
    write: values.write ?? false,
    configFile: parseConfigFlag(values.config),
  };
}

async function analyzeProject(loaded: LoadedProject, sensitivity: number): Promise<AnalysisDraft> {
  const spin = spinner();
  spin.start(`Reading ${loaded.project.audio}`);

  const analysis = await clearSpinnerOnError(spin, async () => {
    const energy = await readEnvelope(join(loaded.dir, loaded.project.audio));
    spin.message('Analyzing');
    return draftFrom(energy, sensitivity);
  });

  spin.stop(audioSummary(analysis));
  return analysis;
}

/** Sections and tempo estimated from master audio, without modifying detected times. */
function draftFrom(energy: Envelope, sensitivity: number): AnalysisDraft {
  const bpm = estimateBpm(energy);
  const drafted = detectSections(energy, { sensitivity });

  return {
    annotations: drafted,
    bpm,
    beatOffset: bpm ? estimateBeatOffset(energy, bpm) : null,
    seconds: energy.bass.length * energy.hop,
    energy,
  };
}

const audioSummary = ({ seconds, bpm }: AnalysisDraft) => {
  const tempo = bpm ? `, ${bold(`${Math.round(bpm)} BPM`)}` : ', no steady tempo';
  return `${formatDuration(seconds)} of audio${tempo}`;
};

function showAnalysis({ energy, annotations }: AnalysisDraft): void {
  const lines = overviewLines(energy, annotations);
  if (annotations.length > 0) {
    // Padded names line the intensities up; trimmed because an uncoloured terminal shows the padding.
    lines.push('', ...annotations.map((event) => eventLine(event).trimEnd()));
  }
  log.message(lines);
}

/**
 * The set's bass energy as one row of bars, lit where a drafted drop has the bass in, and the
 * drafted annotations marked under it: what the drafts were read from, to judge --sensitivity by.
 */
function overviewLines(energy: Envelope, annotations: DraftAnnotation[]): string[] {
  const { step, bass } = summarizeEnvelope(energy, overviewColumns());
  const bars = bass.map((level, column) => {
    const bar = LEVELS[Math.round(level * (LEVELS.length - 1))]!;
    return bassIsIn(annotations, (column + 1) * step) ? accent(bar) : dim(bar);
  });
  if (annotations.length === 0) return [bars.join('')];

  const markers = Array<string>(bass.length).fill(' ');
  for (const event of annotations) {
    const column = Math.min(bass.length - 1, Math.floor(event.at / step));
    markers[column] = event.kind === 'drop' ? accent('▲') : steel('▼');
  }
  return [bars.join(''), markers.join('').trimEnd()];
}

/** As wide as the terminal allows beside the rail, and no wider than reads at a glance. */
const overviewColumns = () => clamp((process.stdout.columns ?? 80) - 4, 16, 120);

/** Whether the drafts have the bass in at `time`. Before the first, the set is the opposite of it. */
function bassIsIn(annotations: DraftAnnotation[], time: number): boolean {
  const latest = annotations.findLast((event) => event.at <= time);
  if (latest) return latest.kind === 'drop';
  return annotations[0]?.kind === 'breakdown';
}

const eventLine = (event: DraftAnnotation): string => {
  const time = dim(formatTime(event.at).padStart(7));
  const name = event.kind.padEnd(9);
  if (event.kind !== 'drop') return `${time}  ${steel(name)}`;
  return `${time}  ${accent(name)} ${dim(`intensity ${event.intensity.toFixed(2)}`)}`;
};

/** The dry run prints every drafted event, not just the ones the configuration is missing. */
function printDraft(
  annotations: DraftAnnotation[],
  changes: DraftChanges,
  configFile: string,
): void {
  const draft: Record<string, unknown> = {};
  if (changes.bpm) {
    draft.bpm = changes.bpm;
    draft.beatOffset = changes.beatOffset;
  }
  draft.annotations = annotations.map(draftAnnotationEntry);

  process.stdout.write(`\n${highlightYaml(stringify(draft))}`);
  outro(`Add the block above to ${configFile}, or re-run with --write.`);
}

function showWrittenChanges(path: string, changes: DraftChanges): void {
  const added: string[] = [];
  if (changes.annotations.length) added.push(`${changes.annotations.length} annotations`);
  if (changes.bpm) added.push(`bpm: ${changes.bpm} with beatOffset`);
  outro(`Added ${added.join(' and ')} to ${formatPath(path)}`);
}
