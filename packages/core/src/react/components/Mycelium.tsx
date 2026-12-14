import { veinMap, pulses } from '../../mycelium.ts';
import { MyceliumConfigSchema, type MyceliumConfig } from '../../visualizers.ts';
import { useFrame } from '../frame.tsx';
import { usePhotoLight } from './photo.ts';
import { PreparedCache } from './prepared.ts';

export { MyceliumConfigSchema, type MyceliumConfig };
const maps = new PreparedCache<ReturnType<typeof veinMap>>('mycelium');

export function Mycelium({ config }: { config: MyceliumConfig }) {
  const { analyzer, timeSeconds } = useFrame();
  const { x, y, gain, travel } = config;
  const canvas = usePhotoLight(
    maps,
    { resolution: 960, settings: [x, y] },
    (luma, size) => veinMap(luma, size, x, y),
    ({ delay, broad, fine }, pixels) => {
      const { bass, highs } = pulses(analyzer, timeSeconds, travel);
      for (let i = 0; i < delay.length; i++) {
        const d = delay[i]!;
        const gold = bass[d]! * broad[i]! * gain;
        const cyan = highs[d]! * fine[i]! * gain;
        pixels[4 * i] = gold * 180 + cyan * 24;
        pixels[4 * i + 1] = gold * 152 + cyan * 217;
        pixels[4 * i + 2] = gold * 66 + cyan * 208;
      }
    },
  );
  return canvas && <canvas className="sc-mycelium" {...canvas} />;
}
