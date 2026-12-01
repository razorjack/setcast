import {
  controlActionLevel,
  isLevelAction,
  midiKey,
  parseMidiAction,
  type MidiAction,
  type MidiMapping,
  type MidiMessage,
} from './midi.ts';

export interface MidiControl {
  action: MidiAction;
  value: number;
  /** The message that set it: control actions toggle on a note and follow a control change. */
  kind: MidiMessage['kind'];
}

/** Feed decoded messages and validated immutable mappings. Hosts own flush cadence. */
export class MidiControlBuffer {
  private mapping: MidiMapping | null = null;
  private pending = new Map<MidiAction, MidiControl>();
  private pressed = new Set<string>();

  push(message: MidiMessage, mapping: MidiMapping): MidiControl | null {
    this.sync(mapping);
    const key = midiKey(message);
    const action = mapping[key];
    if (!action) return null;
    const control = { action, value: message.value, kind: message.kind };
    if (message.kind === 'note' && parseMidiAction(action).kind === 'control') {
      const queued = this.pending.get(action);
      if (!queued) return control;
      // The note toggles the level that the queued control change sets, which the host has not seen.
      this.pending.delete(action);
      return { action, value: controlActionLevel('note', message.value, queued.value), kind: 'cc' };
    }
    if (isLevelAction(action)) {
      this.pending.set(action, control);
      return null;
    }
    if (message.kind === 'cc') {
      if (message.value < 0.5) {
        this.pressed.delete(key);
        return null;
      }
      if (this.pressed.has(key)) return null;
      this.pressed.add(key);
    }
    return control;
  }

  flush(mapping: MidiMapping): MidiControl[] {
    this.sync(mapping);
    const controls = [...this.pending.values()];
    this.pending.clear();
    return controls;
  }

  reset() {
    this.mapping = null;
    this.pending.clear();
    this.pressed.clear();
  }

  private sync(mapping: MidiMapping) {
    if (mapping === this.mapping) return;
    this.reset();
    this.mapping = mapping;
  }
}
