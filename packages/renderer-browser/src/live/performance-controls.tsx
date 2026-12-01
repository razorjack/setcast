import { useEffect, useRef, useState } from 'react';
import { controlTargets, type ModRoute } from '@setcast/core';
import { ScenePads } from './bank.tsx';
import { CueControls } from './cue-controls.tsx';
import { MidiControls } from './midi-controls.tsx';
import { SequenceControls } from './sequence-controls.tsx';
import type { LiveShow } from './show.ts';
import type { LivePerformance } from './performance.ts';

interface Props {
  show: LiveShow;
  available: boolean;
  running: boolean;
}

export function PerformanceControls({ show, available, running }: Props) {
  const { performance } = show;
  return (
    <section className="sc-performance" aria-label="Performance">
      <div className="sc-performance-faders">
        <PerformanceFader
          name="Intensity"
          value={performance.target.intensity}
          max={2}
          disabled={Boolean(performance.transition)}
          change={(intensity) => performance.change({ intensity })}
        />
        <PerformanceFader
          name="Brightness"
          value={performance.target.brightness}
          max={1}
          disabled={Boolean(performance.transition)}
          change={(brightness) => performance.change({ brightness })}
        />
        <button
          className="sc-button"
          aria-pressed={performance.blackout}
          onClick={performance.toggleBlackout}
        >
          {performance.blackout ? 'Restore output' : 'Blackout'}
        </button>
      </div>
      <ControlFaders performance={performance} routes={show.shown.modulation} />
      <CueControls cues={show.cues} running={running} />
      <ScenePads
        bank={show.bank}
        recall={show.recall}
        performance={performance}
        running={running}
        active={show.activePreset}
      />
      <SequenceControls
        sequence={show.sequence}
        bank={show.bank}
        available={available}
        active={show.activePreset}
        transitioning={Boolean(performance.transition && performance.transition.phase !== 'queued')}
      />
      <MidiControls midi={show.midi} />
    </section>
  );
}

/** A slider for each control a route of the scene on output reads, labelled with its targets. */
function ControlFaders({
  performance,
  routes,
}: {
  performance: LivePerformance;
  routes: readonly ModRoute[];
}) {
  const controls = controlTargets(routes);
  if (controls.length === 0)
    return (
      <p className="sc-performance-hint">
        No route reads a control. Add a modulation route with source: control:1 to live.yaml to
        drive its target from a slider here or a MIDI knob mapped to control-1.
      </p>
    );
  return (
    <div className="sc-performance-faders sc-performance-controls">
      {controls.map(({ control, targets }) => (
        <PerformanceFader
          key={control}
          name={`Control ${control}`}
          detail={targets.join(', ')}
          value={performance.control(control)}
          max={1}
          disabled={Boolean(performance.transition)}
          change={(level) => performance.setControl(control, level)}
        />
      ))}
    </div>
  );
}

interface FaderProps {
  name: string;
  /** What the fader drives, shown after its name. */
  detail?: string;
  value: number;
  max: number;
  disabled: boolean;
  change: (value: number) => void;
}
function PerformanceFader({ name, detail, value, max, disabled, change }: FaderProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const pending = useRef<number | null>(null);
  const currentChange = useRef(change);
  currentChange.current = change;
  const commit = () => {
    if (pending.current !== null) currentChange.current(pending.current);
    pending.current = null;
    setDraft(null);
  };
  useEffect(() => {
    const timer = setInterval(() => {
      if (pending.current === null) return;
      currentChange.current(pending.current);
      pending.current = null;
    }, 100);
    return () => clearInterval(timer);
  }, []);
  return (
    <label>
      <span>
        {name}
        {detail && <small> · {detail}</small>}
      </span>
      <output>{Math.round((draft ?? value) * 100)}%</output>
      <input
        aria-label={name}
        type="range"
        min={0}
        max={max}
        step={0.01}
        value={draft ?? value}
        disabled={disabled}
        onChange={(event) => {
          pending.current = Number(event.target.value);
          setDraft(pending.current);
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </label>
  );
}
