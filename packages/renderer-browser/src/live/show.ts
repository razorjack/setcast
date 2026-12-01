import {
  controlActionLevel,
  parseMidiAction,
  type MidiControl,
  type ResolvedLiveProject,
} from '@setcast/core';
import { useSequence } from './sequence-session.ts';
import { usePreparedScene } from './prepared-scene.ts';
import { usePerformance, type LivePerformance } from './performance.ts';
import { useSceneBank, useSceneRecall, type SceneBank, type SceneRecall } from './bank.tsx';
import { useSessionJournal, type JournalProps } from './journal.tsx';
import { useMidi } from './midi.ts';
import type { SceneControl } from './scene-control.ts';
import type { LiveInput } from './input.ts';
import { useAnnouncements } from './announcements.ts';
import { useLiveCues, type LiveCues } from './cues.ts';
import { useExternalEvents } from './events.ts';
import type { Report } from '../player/report.ts';

/**
 * What the operator plays during the set: levels, cues, scene recall, the sequence, MIDI and the
 * journal.
 */
export function useLiveShow(
  initial: ResolvedLiveProject,
  input: LiveInput,
  scene: SceneControl,
  report: Report,
) {
  const performance = usePerformance(initial, input, {
    running: input.snapshot.status.phase === 'running',
    time: () => input.capture.audio?.capturedTime ?? 0,
    recall: scene.recall,
    // The journal needs the performance for its snapshots, so it is created below; ramps
    // only start after both exist.
    record: (event) => journal.performance(event),
  });
  const { prepared, ready } = usePreparedScene(scene, performance);
  const bank = useSceneBank(report);
  const sceneRecall = useSceneRecall({
    performance,
    tempo: scene.tempo,
    report,
    audio: input.capture.audio,
  });
  const { journal, cues } = useJournalCues({
    input,
    report,
    art: prepared.art,
    performance: () => performance.ramp,
    selection: { ...prepared.selection, input: input.settings },
  });
  const { sequence, manualRecall } = useSequence(initial, input, {
    recall: sceneRecall,
    performance,
    project: scene.project,
    report,
  });
  const announcements = useAnnouncements(input, journal);
  const dispatch = midiDispatch({ input, scene, performance, bank, cues, recall: manualRecall });
  const midi = useMidi(dispatch, report, initial.live.midi);
  return {
    announcements,
    cues,
    performance,
    bank,
    recall: manualRecall,
    sequence,
    journal,
    midi,
    ready,
    activePreset: prepared.selection.preset ?? null,
    /** The scene on output, whose routes decide which control sliders the panel shows. */
    shown: prepared.project,
  };
}

export type LiveShow = ReturnType<typeof useLiveShow>;

/**
 * The journal and the session's cues, which leave the stage when the journal starts. External
 * events reach both.
 */
function useJournalCues(options: Omit<JournalProps, 'started'>) {
  const { input, report } = options;
  const journal = useSessionJournal({ ...options, started: () => cues.clear() });
  const cues = useLiveCues({ input, journal, report });
  useExternalEvents({ input, cues, journal, report });
  return { journal, cues };
}

interface Dispatch {
  input: LiveInput;
  scene: SceneControl;
  performance: LivePerformance;
  bank: SceneBank;
  cues: LiveCues;
  recall: SceneRecall;
}

function midiDispatch(target: Dispatch) {
  return ({ action, value, kind }: MidiControl) => {
    const parsed = parseMidiAction(action);
    switch (parsed.kind) {
      case 'level':
        if (parsed.level === 'intensity') target.performance.change({ intensity: value * 2 });
        else target.performance.change({ brightness: value });
        return;
      case 'control':
        target.performance.setControl(
          parsed.control,
          controlActionLevel(kind, value, target.performance.control(parsed.control)),
        );
        return;
      case 'toggle':
        toggle(parsed.toggle, target);
        return;
      case 'scene':
        recallPad(parsed.pad, target);
        return;
      case 'cue':
        target.cues.fire(parsed.cue);
    }
  };
}

function toggle(name: 'blackout' | 'branding' | 'messages', { performance, scene }: Dispatch) {
  if (name === 'blackout') performance.toggleBlackout();
  else if (name === 'branding') scene.branding.toggle('visible');
  else scene.branding.toggle('messages');
}

function recallPad(pad: number, { input, bank, recall }: Dispatch) {
  if (input.snapshot.status.phase !== 'running') return;
  const selected = bank.scenes[pad];
  if (selected) void recall.start(selected.preset);
}
