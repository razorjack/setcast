import { ProfileImport } from './profile-import.tsx';
import { useState } from 'react';
import { CUE_KINDS, MIDI_ACTIONS, MidiActionSchema } from '@setcast/core';
import type { LiveMidi } from './midi.ts';

type Props = { midi: LiveMidi };
export function MidiControls({ midi }: Props) {
  return (
    <details className="sc-performance-midi">
      <summary>
        MIDI controls
        {midi.selected && !midi.devices.some((device) => device.id === midi.selected)
          ? ' · Disconnected'
          : ''}
      </summary>
      <p className="sc-midi-profile-source">
        {midi.profile.source} · {midi.profile.config.name} · {Object.keys(midi.mapping).length}{' '}
        mappings
      </p>
      <p>
        {midi.profile.sessionOnly
          ? 'Project mappings are loaded at startup. Export session changes to keep them.'
          : 'Changes are saved in this browser. Export a profile to use it on another machine.'}
      </p>
      {!midi.connected && (
        <button
          className="sc-button"
          disabled={midi.connecting}
          onClick={() => void midi.connect()}
        >
          Connect MIDI
        </button>
      )}
      {midi.connected && <MidiMappingControls midi={midi} />}
      {midi.learning && <p role="status">Move or press the controller for {midi.learning}.</p>}
      <MidiTransfer midi={midi} />
      <MidiMappings midi={midi} />
    </details>
  );
}

/** The learn list: every fixed action, the built-in cue actions and one for a namespaced cue. */
const LEARN_CHOICES = [...MIDI_ACTIONS, ...CUE_KINDS.map((kind) => `cue:${kind}`)];
const NAMESPACED_CUE = 'cue:<namespace>:<name>';

function MidiMappingControls({ midi }: Props) {
  const [choice, setChoice] = useState('intensity');
  const [cueKind, setCueKind] = useState('');
  const namespaced = choice === NAMESPACED_CUE;
  const action = MidiActionSchema.safeParse(namespaced ? `cue:${cueKind.trim()}` : choice);
  const problem = namespaced && cueKind.trim() && action.error?.issues[0]?.message;
  return (
    <div className="sc-performance-timing">
      <MidiInputChoice midi={midi} />
      <label>
        Control
        <select
          aria-label="MIDI action"
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
        >
          {LEARN_CHOICES.map((entry) => (
            <option key={entry}>{entry}</option>
          ))}
          <option>{NAMESPACED_CUE}</option>
        </select>
      </label>
      {namespaced && (
        <label>
          Cue kind
          <input
            aria-label="MIDI cue kind"
            placeholder="vj:strobe"
            value={cueKind}
            onChange={(event) => setCueKind(event.target.value)}
          />
        </label>
      )}
      <button
        className="sc-button"
        disabled={!midi.selected || (!midi.learning && !action.success)}
        onClick={() => midi.learn(midi.learning ? null : (action.data ?? null))}
      >
        {midi.learning ? 'Cancel learning' : 'Learn MIDI'}
      </button>
      {problem && <p>{problem}</p>}
    </div>
  );
}

function MidiInputChoice({ midi }: Props) {
  return (
    <label>
      MIDI input
      <select
        aria-label="MIDI input"
        value={midi.selected}
        onChange={(event) => midi.select(event.target.value)}
      >
        <option value="">Choose input</option>
        {midi.devices.map((device) => (
          <option key={device.id} value={device.id}>
            {device.name ?? device.id}
          </option>
        ))}
      </select>
    </label>
  );
}

function MidiTransfer({ midi }: Props) {
  return (
    <div className="sc-performance-timing">
      <button className="sc-button" onClick={midi.profile.download}>
        Export MIDI profile
      </button>
      <ProfileImport label="Import MIDI profile" upload={midi.upload} />
      <button className="sc-button" onClick={midi.reset}>
        Reset MIDI mappings
      </button>
    </div>
  );
}

function MidiMappings({ midi }: Props) {
  const entries = Object.entries(midi.mapping);
  return (
    <details className="sc-midi-mappings">
      <summary>Mapping list · {entries.length}</summary>
      {entries.length ? (
        <div className="sc-midi-mapping-list">
          <table>
            <thead>
              <tr>
                <th>Controller</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(([key, action]) => {
                const [kind, channel, number] = key.split(':');
                return (
                  <tr key={key}>
                    <td>
                      Ch {channel} · {kind === 'cc' ? 'CC' : 'Note'} {number}
                    </td>
                    <td>{action}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No mapped actions. Import a profile, learn a control or reset the defaults.</p>
      )}
    </details>
  );
}
