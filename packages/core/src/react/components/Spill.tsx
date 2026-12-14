import { lightShafts } from '../../spill.ts';
import { SpillConfigSchema, type SpillConfig } from '../../visualizers.ts';
import { useAudioFeatures } from '../frame.tsx';
import { usePhotoLight } from './photo.ts';
import { PreparedCache } from './prepared.ts';

export { SpillConfigSchema, type SpillConfig };
const maps = new PreparedCache<ReturnType<typeof lightShafts>>('spill');

export function Spill({ config }: { config: SpillConfig }) {
  const { bass, mids, highs, onset } = useAudioFeatures();
  const { lights, gain } = config;
  const canvas = usePhotoLight(
    maps,
    { resolution: 640, settings: [lights] },
    (luma, size) => lightShafts(luma, size, lights),
    ({ lamps, shafts }, pixels) => {
      const light = gain * (0.13 + 0.68 * bass * bass + 0.54 * onset + 0.15 * mids);
      const glare = gain * (0.13 + 0.4 * highs);
      for (let i = 0; i < lamps.length; i++) {
        const shine = light * shafts[i]!;
        const core = glare * lamps[i]! * 180;
        pixels[4 * i] = shine * 152 + core;
        pixels[4 * i + 1] = shine * 177 + core;
        pixels[4 * i + 2] = shine * 195 + core;
      }
    },
  );
  return canvas && <canvas className="sc-spill" {...canvas} />;
}
