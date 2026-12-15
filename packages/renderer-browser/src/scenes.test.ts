import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vite-plus/test';
import { linkDirectory } from '../../../scripts/test-links.ts';
import { loadLiveProject, saveScene } from '@setcast/core/node';
import { savedScene, savedScenes } from './scenes.ts';

test('scene bank lists manual saves, rebases assets, and rejects root and escaped presets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-scene-bank-'));
  const outside = await mkdtemp(join(tmpdir(), 'setcast-scene-outside-'));
  try {
    await writeFile(join(root, 'own.css'), '');
    await writeFile(join(root, 'art.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await writeFile(
      join(root, 'live.yaml'),
      'theme: ./own.css\nbackground: art.svg\ntitle: Booth\nbranding: {logo: art.svg, name: Booth}\n',
    );
    const { project } = await loadLiveProject(root);
    const selection = {
      theme: 'own',
      art: 'project' as const,
      performance: { intensity: 0.5, brightness: 0.6 },
    };
    const saved = await saveScene(root, project, selection);
    await saveScene(root, project, selection, { kind: 'journal' });
    expect(await savedScenes(root)).toEqual([{ preset: saved.directory, title: 'Booth' }]);
    const recalled = await savedScene(root, saved.directory);
    expect(recalled.background).toBe(`${saved.directory}/assets/0.svg`);
    expect(recalled.performance).toEqual(selection.performance);
    expect(recalled.branding?.logo).toBe(`${saved.directory}/assets/0.svg`);
    const renamed = await saveScene(root, project, {
      ...selection,
      branding: { ...project.branding!, name: 'Stage', position: 'center' },
    });
    expect((await savedScene(root, renamed.directory)).branding).toMatchObject({
      name: 'Stage',
      position: 'center',
      logo: `${renamed.directory}/assets/0.svg`,
    });
    const unbranded = await saveScene(root, project, { ...selection, branding: null });
    expect((await savedScene(root, unbranded.directory)).branding).toBeNull();
    await expect(savedScene(root, '.')).rejects.toThrow('names its root');
    await linkDirectory(outside, join(root, 'saved-scene-escape'));
    await expect(savedScene(root, 'saved-scene-escape')).rejects.toThrow('leaves the project');
    expect(await savedScenes(root)).toHaveLength(3);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('a recalled scene may name a built-in theme from the host table', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-scene-themes-'));
  try {
    await writeFile(join(root, 'steel.css'), '.setcast.theme-steel {}');
    await mkdir(join(root, 'saved-scene-a'));
    await writeFile(join(root, 'saved-scene-a/live.yaml'), 'theme: steel\n');
    const themes = { steel: { name: 'steel', cssFile: join(root, 'steel.css'), modulation: [] } };
    await expect(savedScene(root, 'saved-scene-a')).rejects.toThrow('Unknown theme "steel"');
    expect((await savedScene(root, 'saved-scene-a', themes)).theme).toBe('steel');
    expect(await savedScenes(root, themes)).toEqual([{ preset: 'saved-scene-a', title: 'steel' }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
