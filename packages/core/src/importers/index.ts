import { Registry } from '../registry.ts';
import { cueImporter } from './cue.ts';
import { plainImporter } from './plain.ts';
import type { Importer } from './importer.ts';

export const importers = new Registry<Importer>('importer');
importers.add(cueImporter);
importers.add(plainImporter);
