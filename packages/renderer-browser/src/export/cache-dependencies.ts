import type { ResolvedProject } from '@setcast/core';

// Only Branding reads announcement text in the built-in export entry. A plugin package can read
// arbitrary project fields, even while none of its contributions is configured, because the
// bundle imports it, so it must not inherit this dependency contract.
const auditedVisualizers = new Set([
  'spectrum',
  'radial',
  'meters',
  'oscilloscope',
  'vectorscope',
  'spectrogram',
  'ridgeline',
  'overview',
  'bloom',
  'field',
  'tunnel',
  'constellation',
]);

const auditedEffects = new Set(['grain', 'grade', 'crt', 'haze', 'glitch', 'vhs', 'signal']);

type AnnouncementProject = Pick<
  ResolvedProject,
  'fps' | 'announcements' | 'visualizers' | 'effects' | 'plugins' | 'scenes'
>;

/** Only text changes can be local; metadata, ordering and all other project inputs stay global. */
export function announcementDependencies(project: AnnouncementProject) {
  if (project.announcements.length === 0 || readsUnauditedCode(project)) return null;
  const announcements = project.announcements.map((entry) => ({ ...entry }));
  const { fps } = project;
  return {
    metadata: announcements.map(({ text: _text, ...metadata }) => metadata),
    texts(range: [number, number]): [number, string][] {
      const first = range[0] / fps;
      const last = range[1] / fps;
      return announcements.flatMap((entry, index) => {
        // Match messageAt's subtraction; adding at + seconds can round differently at expiry.
        const overlaps = entry.at <= last && first - entry.at < entry.seconds;
        return overlaps ? [[index, entry.text] as [number, string]] : [];
      });
    },
  };
}

function readsUnauditedCode(project: AnnouncementProject) {
  return [project, ...(project.scenes ?? []).map(({ scene }) => scene)].some(
    (scene) =>
      (scene.plugins?.length ?? 0) > 0 ||
      scene.visualizers.some(({ name }) => !auditedVisualizers.has(name)) ||
      scene.effects.some(({ name }) => !auditedEffects.has(name)),
  );
}
