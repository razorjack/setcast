import { chapterProblems, SetcastError, youtubeDescription } from '@setcast/core';
import { CONFIG_OPTION, parseCommandArgs, parseConfigFlag } from '../args.ts';
import { load } from '../project.ts';
import { warn } from '../ui.ts';

export const help = `setcast chapters [dir] [--config file.yaml]

Prints a YouTube description with chapter timestamps derived from the tracklist.
Anything that would stop YouTube from showing the chapters is reported on stderr.
  --config  a YAML file in <dir>, by name only, to read instead of setcast.yaml`;

export async function run(argv: string[]): Promise<void> {
  const { values, positionals } = parseCommandArgs(argv, CONFIG_OPTION, help);
  if (positionals.length > 1) throw new SetcastError('chapters takes one project directory.', help);
  const configFile = parseConfigFlag(values.config);
  const { project } = await load(positionals[0], { configFile });
  process.stdout.write(youtubeDescription(project.title, project.mix));
  for (const problem of chapterProblems(project.mix)) warn(problem);
}
