import { stringify } from 'yaml';
import {
  toSeconds,
  Timeline,
  formatTimecode,
  SetcastError,
  type ResolvedProject,
} from '@setcast/core';
import {
  CONFIG_OPTION,
  parseAt,
  parseCommandArgs,
  parseConfigFlag,
  timeWithinAudio,
} from '../args.ts';
import { load } from '../project.ts';
import { highlightYaml } from '../ui.ts';

export const help = `setcast inspect [dir] [--at MM:SS] [--json] [--config file.yaml]
setcast inspect [dir] --appearance [--theme name] [--config file.yaml]

Inspect the finite mix timeline and the origin of each contribution boundary.
  --at          also inspect contributors, focus, sections and upcoming entries at this time
  --json        export the normalized document with materialized IDs (or a query with --at).
                Document times are integer microseconds, not authoring YAML seconds.
  --appearance  print visualizer, effects, tracklist and panel as the project resolves them
                now, as YAML to paste into the configuration and extend; a theme's defaults
                included
  --theme       with --appearance: resolve with this theme instead of the configuration's theme:
  --config      a YAML file in <dir>, by name only, to read instead of setcast.yaml`;

export async function run(argv: string[]): Promise<void> {
  const { values, positionals } = parseCommandArgs(
    argv,
    {
      at: { type: 'string' },
      json: { type: 'boolean' },
      appearance: { type: 'boolean' },
      theme: { type: 'string' },
      ...CONFIG_OPTION,
    },
    help,
  );
  requireAppearanceFlags(values);
  const configFile = parseConfigFlag(values.config);

  if (values.appearance) {
    const { project } = await load(positionals[0], { configFile, theme: values.theme });
    process.stdout.write(highlightYaml(stringify(printedAppearance(project))));
    return;
  }

  const { project } = await load(positionals[0], { configFile });
  inspectTimeline(project, values);
}

function requireAppearanceFlags(values: {
  at?: string;
  json?: boolean;
  appearance?: boolean;
  theme?: string;
}) {
  if (values.theme !== undefined && !values.appearance)
    throw new SetcastError('--theme applies to --appearance only.', help);
  if (values.appearance && (values.at !== undefined || values.json))
    throw new SetcastError('--appearance prints YAML and takes neither --at nor --json.', help);
}

/**
 * The keys whose project value replaces the theme's default wholesale, as the project resolves
 * them now. `theme` and `modulation` are left out: the first may be a file path, and the resolved
 * routes include the theme's and the effects' defaults, which pasting would turn into authored
 * routes that survive a later theme change or effect toggle.
 */
function printedAppearance(project: ResolvedProject) {
  return {
    visualizer: project.visualizers,
    effects: project.effects,
    tracklist: project.tracklist ?? false,
    panel: project.panel ?? false,
  };
}

function inspectTimeline(project: ResolvedProject, values: { at?: string; json?: boolean }) {
  const mix = project.mix;
  const at =
    values.at === undefined
      ? undefined
      : timeWithinAudio(parseAt(values.at), toSeconds(mix.duration), '--at');
  const state = at === undefined ? undefined : new Timeline(mix).at(at);
  if (values.json) {
    process.stdout.write(`${JSON.stringify(state ?? mix, null, 2)}\n`);
    return;
  }
  console.log(
    `${mix.recordings.length} recordings · ${mix.plays.length} plays · ${mix.listings.length} listings · ${project.presentation} presentation`,
  );
  for (const interval of mix.contributions) {
    const from = formatTimecode(toSeconds(interval.from));
    const until = formatTimecode(toSeconds(interval.until));
    console.log(
      `${interval.play} [${from}, ${until}) ${interval.origins.from.kind} (${interval.origins.from.path}) → ${interval.origins.until.kind} (${interval.origins.until.path})`,
    );
  }
  if (state) {
    console.log(`At ${formatTimecode(at!)}: ${state.currentPlayCount} current plays`);
    console.log(`Focus: ${state.focusPlays.map((entry) => entry.play.id).join(', ') || '(none)'}`);
    console.log(JSON.stringify(state, null, 2));
  }
}
