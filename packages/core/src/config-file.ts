import { SetcastError } from './errors.ts';

/** The configuration file a recorded project reads unless another is selected. */
export const CONFIG_FILE = 'setcast.yaml';

/**
 * A configuration file name as `LoadOptions.configFile` and the CLI's `--config` take it: a `.yaml`
 * or `.yml` file in the project directory, named without a directory part, because its paths are
 * relative to that directory. `label` names the option in the error.
 */
export function requireConfigName(name: string, label = 'configFile'): string {
  const example = 'portrait.yaml';
  const fileName =
    name
      .replace(/^[a-zA-Z]:/, '')
      .split(/[\\/]/)
      .findLast(Boolean) ?? example;
  if (!name.trim())
    throw new SetcastError(
      `${label} is empty.`,
      `Pass the name of a YAML file in the project directory, e.g. ${label} ${example}.`,
    );
  if (/^(?:[a-zA-Z]:|[\\/])/.test(name))
    throw new SetcastError(
      `${label} "${name}" is an absolute or drive-qualified path, but a configuration is named by its file name in the project directory.`,
      `Pass ${label} ${fileName} with the file in the project directory, because its paths are relative to that directory.`,
    );
  if (/[\\/]/.test(name))
    throw new SetcastError(
      `${label} "${name}" has a directory part, but a configuration must sit in the project directory.`,
      `Move the file into the project directory and pass ${label} ${fileName}, or select the directory that holds it as the project.`,
    );
  if (!/\.ya?ml$/i.test(name))
    throw new SetcastError(
      `${label} "${name}" is not a YAML file name.`,
      `Name a .yaml or .yml file in the project directory, e.g. ${label} ${example}.`,
    );
  if (name === 'live.yaml')
    throw new SetcastError(
      `${label} live.yaml names the live configuration, but ${label} selects a recorded configuration.`,
      'setcast live, setcast validate --live and loadLiveProject read live.yaml. Name a recorded configuration such as setcast.yaml.',
    );
  return name;
}
