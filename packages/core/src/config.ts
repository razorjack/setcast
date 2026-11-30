import { PluginsSchema } from './plugins.ts';
import { z } from 'zod';
import { AnnouncementsSchema, BrandingSchema } from './branding.ts';
import { PerformanceSchema, AutomationSchema } from './live/performance.ts';
import { TimeSchema } from './time-schema.ts';
import { MixInputShape } from './mix/mix-schema.ts';
import { ModRouteSchema } from './modulation.ts';
import { TracklistSchema } from './mix/tracklist.ts';

/** A path relative to the project directory; `loadProject` checks that it stays inside it. */
const relativePath = (what: string, required = `${what} must be a file path.`) =>
  z.string({ error: required }).min(1, { error: `${what} path cannot be empty.` });

const GraphicsBackendSchema = z.enum(
  ['auto', 'default', 'angle', 'egl', 'swiftshader', 'swangle', 'vulkan', 'angle-egl'],
  {
    error:
      'gl must be auto, default, angle, egl, swiftshader, swangle, vulkan or angle-egl. Use auto for the platform default.',
  },
);
export type GraphicsBackend = z.infer<typeof GraphicsBackendSchema>;

const ExportProfileSchema = z.enum(['standard', 'fast'], {
  error:
    'profile must be standard or fast. Use fast for faster exports with small quality differences.',
});
export type ExportProfile = z.infer<typeof ExportProfileSchema>;

const X264PresetSchema = z.enum(
  [
    'ultrafast',
    'superfast',
    'veryfast',
    'faster',
    'fast',
    'medium',
    'slow',
    'slower',
    'veryslow',
    'placebo',
  ],
  {
    error:
      'x264Preset must be ultrafast, superfast, veryfast, faster, fast, medium, slow, slower, veryslow or placebo. Use medium for the default compression effort.',
  },
);
export type X264Preset = z.infer<typeof X264PresetSchema>;

const HardwareAccelerationSchema = z.enum(['disable', 'if-possible', 'required'], {
  error: 'hardwareAcceleration must be disable, if-possible or required.',
});
export type HardwareAcceleration = z.infer<typeof HardwareAccelerationSchema>;
export type VideoBitrate = `${number}${'k' | 'K' | 'M'}`;

const bitrateError = 'videoBitrate must be a positive bitrate such as 12M or 12000k.';
const VideoBitrateSchema = z
  .string({ error: bitrateError })
  .regex(/^(?:\d+(?:\.\d+)?|\.\d+)[kKM]$/, { error: bitrateError })
  .refine((value) => Number.isFinite(Number(value.slice(0, -1))) && parseFloat(value) > 0, {
    error: bitrateError,
  })
  .transform((value): VideoBitrate => value as VideoBitrate);

const outputShape = {
  codec: z
    .enum(['h264', 'prores-4444'], {
      error: 'codec must be h264 or prores-4444.',
    })
    .default('h264'),
  transparent: z.boolean({ error: 'transparent must be true or false.' }).default(false),
  width: z
    .number({ error: 'width must be a number of pixels.' })
    .int({ error: 'width must be a whole number of pixels.' })
    .min(16, { error: 'width must be at least 16 pixels.' })
    .default(1920),
  height: z
    .number({ error: 'height must be a number of pixels.' })
    .int({ error: 'height must be a whole number of pixels.' })
    .min(16, { error: 'height must be at least 16 pixels.' })
    .default(1080),
  fps: z
    .union([z.literal(24), z.literal(25), z.literal(30), z.literal(50), z.literal(60)], {
      error: 'fps must be 24, 25, 30, 50 or 60.',
    })
    .default(30),
  file: z
    .string({ error: 'file must be an output path ending in .mp4, .mov or .mkv.' })
    .regex(/\.(?:[mM][pP]4|[mM][oO][vV]|[mM][kK][vV])$/, {
      error: 'file must end in .mp4, .mov or .mkv.',
    })
    .optional(),
  gl: GraphicsBackendSchema.default('auto'),
  profile: ExportProfileSchema.default('standard'),
  parallelEncoding: z
    .boolean({
      error: 'parallelEncoding must be true or false. Use false to encode after capture.',
    })
    .default(true),
  x264Preset: X264PresetSchema.optional(),
  chunkSeconds: z
    .number({
      error: 'chunkSeconds must be a whole number from 0 to 60. Use 0 to disable chunking.',
    })
    .int({ error: 'chunkSeconds must be a whole number from 0 to 60. Use 0 to disable chunking.' })
    .min(0, {
      error: 'chunkSeconds must be a whole number from 0 to 60. Use 0 to disable chunking.',
    })
    .max(60, {
      error: 'chunkSeconds must be a whole number from 0 to 60. Use 0 to disable chunking.',
    })
    .default(60),
  hardwareAcceleration: HardwareAccelerationSchema.default('disable'),
  videoBitrate: VideoBitrateSchema.optional(),
  /** x264 constant rate factor: lower is better and bigger. 1-51. */
  crf: z
    .number({ error: 'crf must be a whole number from 1 to 51.' })
    .int({ error: 'crf must be a whole number from 1 to 51.' })
    .min(1, { error: 'crf must be a whole number from 1 to 51.' })
    .max(51, { error: 'crf must be a whole number from 1 to 51.' })
    .optional(),
  /** Quality of the intermediate frames the encoder reads. Dark gradients band below ~90. */
  jpegQuality: z
    .number({ error: 'jpegQuality must be a whole number from 1 to 100.' })
    .int({ error: 'jpegQuality must be a whole number from 1 to 100.' })
    .min(1, { error: 'jpegQuality must be a whole number from 1 to 100.' })
    .max(100, { error: 'jpegQuality must be a whole number from 1 to 100.' })
    .optional(),
};

export const DisplaySchema = z.strictObject({
  width: outputShape.width,
  height: outputShape.height,
  fps: outputShape.fps,
});

export const OutputSchema = z
  .strictObject(outputShape, {
    error: (issue) => unknownOutputKey(issue, Object.keys(outputShape)),
  })
  .superRefine((output, ctx) => {
    if (output.transparent && output.codec === 'h264') {
      ctx.addIssue({
        code: 'custom',
        path: ['transparent'],
        message: 'H.264 cannot store alpha. Use codec: prores-4444 for transparent output.',
      });
    }
    if (output.codec === 'prores-4444') {
      if (output.file && !/\.mov$/i.test(output.file))
        ctx.addIssue({
          code: 'custom',
          path: ['file'],
          message: 'ProRes 4444 requires a .mov output file.',
        });
      for (const key of ['crf', 'jpegQuality', 'x264Preset', 'videoBitrate'] as const) {
        if (output[key] !== undefined)
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `Remove ${key} for prores-4444. It uses lossless PNG capture and the fixed 4444 encoding profile.`,
          });
      }
      if (output.hardwareAcceleration !== 'disable')
        ctx.addIssue({
          code: 'custom',
          path: ['hardwareAcceleration'],
          message: 'Use hardwareAcceleration: disable for prores-4444.',
        });
      if (output.profile !== 'standard')
        ctx.addIssue({
          code: 'custom',
          path: ['profile'],
          message: 'Use profile: standard for prores-4444.',
        });
    }
  })
  .superRefine((output, ctx) => {
    if (output.codec === 'prores-4444') return;
    const hardware = output.hardwareAcceleration !== 'disable';
    if (hardware && output.x264Preset !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['x264Preset'],
        message:
          'Remove x264Preset when using hardwareAcceleration. It only configures software encoding.',
      });
    }
    if (hardware && !output.videoBitrate) {
      ctx.addIssue({
        code: 'custom',
        path: ['videoBitrate'],
        message: 'Set videoBitrate, e.g. 12M, when enabling hardwareAcceleration.',
      });
    }
    if (output.crf !== undefined && (output.videoBitrate || hardware)) {
      ctx.addIssue({
        code: 'custom',
        path: ['crf'],
        message: 'Remove crf when using videoBitrate or hardwareAcceleration.',
      });
    }
  })
  .transform((output) => {
    if (output.codec === 'prores-4444')
      return {
        ...output,
        file: output.file ?? 'out/set.mov',
        crf: undefined,
        jpegQuality: undefined,
        x264Preset: undefined,
      };
    const fast = output.profile === 'fast';
    const softwarePreset = output.x264Preset ?? (fast ? 'veryfast' : 'medium');
    return {
      ...output,
      file: output.file ?? 'out/set.mp4',
      crf: output.crf ?? (output.videoBitrate ? undefined : 18),
      jpegQuality: output.jpegQuality ?? (fast ? 92 : 95),
      x264Preset: output.hardwareAcceleration === 'disable' ? softwarePreset : undefined,
    };
  });

/** The `output:` block after defaults and profile settings are applied. */
export type OutputConfig = z.output<typeof OutputSchema>;

/** Panel timing when `panel:` is true or left out. */
export const PANEL_DEFAULTS = { dwell: 14, fade: 1.2 };

const panelError = 'panel must be true, false or a mapping such as { dwell: 14, fade: 1.2 }.';

const PanelTimingSchema = z.strictObject(
  {
    /** Seconds the now-playing panel stays up after a track change. 0 keeps it up for the whole set. */
    dwell: z
      .number({ error: 'dwell must be from 0 to 3600 seconds.' })
      .min(0, { error: 'dwell must be from 0 to 3600 seconds.' })
      .max(3600, { error: 'dwell must be from 0 to 3600 seconds.' })
      .default(PANEL_DEFAULTS.dwell),
    /** Seconds it takes to leave once `dwell` is up. */
    fade: z
      .number({ error: 'fade must be from 0 to 60 seconds.' })
      .min(0, { error: 'fade must be from 0 to 60 seconds.' })
      .max(60, { error: 'fade must be from 0 to 60 seconds.' })
      .default(PANEL_DEFAULTS.fade),
  },
  {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? `panel takes dwell and fade, not ${issue.keys.join(', ')}.`
        : panelError,
  },
);

const isMapping = (input: unknown) =>
  typeof input === 'object' && input !== null && !Array.isArray(input);

/** `false` shows no panels; `true` is the default timing. A broken mapping says what is wrong. */
export const PanelSchema = z
  .union([z.boolean(), PanelTimingSchema], {
    error: (issue) => {
      if (issue.code !== 'invalid_union' || !isMapping(issue.input)) return panelError;
      return issue.errors[1]?.[0]?.message ?? panelError;
    },
  })
  .transform((panel) => (panel === true ? PanelTimingSchema.parse({}) : panel));

export const ProjectConfigSchema = z
  .object(
    {
      title: z.string({ error: 'title must be text.' }).default(''),
      /** Displayed clock offset; audio, events, and render ranges remain clip-relative. */
      clockOffset: TimeSchema.default(0),
      /** Displayed total duration; does not change the rendered audio duration. */
      clockTotal: TimeSchema.refine((seconds) => seconds > 0, {
        error: 'clockTotal must be greater than 0. Use the full mix duration, e.g. 56:06.',
      }).optional(),
      audio: relativePath(
        'audio',
        'audio is required: the path to your mix file, e.g. assets/mix.wav.',
      ),
      background: relativePath('background').optional(),
      /** Art of another shape than the frame: crop it to fill (cover), or show it whole (contain). */
      backgroundFit: z
        .enum(['auto', 'cover', 'contain'], {
          error: 'backgroundFit must be auto, cover or contain.',
        })
        .default('auto'),
      theme: z
        .string({ error: 'theme must be a built-in name or CSS file path.' })
        .default('sterile-tech'),
      css: relativePath('css').optional(),
      renderer: z
        .enum(['remotion', 'browser'], {
          error: 'renderer must be remotion or browser.',
        })
        .default('browser'),
      output: OutputSchema.prefault({}),
      ...MixInputShape,
      presentation: z
        .strictObject({
          mode: z
            .enum(['auto', 'playlist', 'dj'], {
              error: 'Choose auto, playlist or dj presentation.',
            })
            .default('auto'),
        })
        .prefault({}),
      modulation: z.array(ModRouteSchema, { error: 'modulation must be a YAML list.' }).default([]),
      plugins: PluginsSchema.optional(),
      /**
       * One block or a list; `resolveVisualizerConfigs` checks each against its own schema.
       * Absent means the theme's default.
       */
      visualizer: z.unknown().optional(),
      /**
       * One block or a list applied in order; `resolveEffectConfigs` checks each against its own
       * schema. Absent means the theme's default.
       */
      effects: z.unknown().optional(),
      panel: PanelSchema.prefault({}),
      /** The listings around the current one. Absent means the theme's default. */
      tracklist: TracklistSchema.optional(),
      /** Tempo of the set; gives CSS `--beat` and `--bar`. `setcast analyze --write` fills it in. */
      bpm: z
        .number({ error: 'bpm must be a number greater than 0 and no more than 400.' })
        .positive({ error: 'bpm must be greater than 0.' })
        .max(400, { error: 'bpm must be no more than 400.' })
        .optional(),
      /**
       * Seconds into the audio of a bar's first beat, so `--bar` lines up with the music.
       * `setcast analyze` drafts the first beat it finds, which may fall elsewhere in the bar.
       */
      beatOffset: TimeSchema.default(0),
      /** Logo, identity and rotating messages drawn over the scene. */
      branding: BrandingSchema.optional(),
      /** Timed one-off lines in the message line, such as a replayed live announcement. */
      announcements: AnnouncementsSchema.default([]),
      performance: PerformanceSchema.optional(),
      automation: AutomationSchema.optional(),
      scenes: z
        .array(
          z.strictObject(
            {
              at: TimeSchema,
              preset: relativePath('scenes[].preset'),
            },
            { error: 'Each scenes entry takes only at and preset. Use {at: 0, preset: scenes/0}.' },
          ),
          { error: 'scenes must be a list of {at, preset} live scene directories.' },
        )
        .optional(),
    },
    { error: 'setcast.yaml must be a YAML mapping of keys and values, not a list.' },
  )
  .strict();

function unknownOutputKey(issue: z.core.$ZodRawIssue, keys: string[]): string | undefined {
  if (issue.code !== 'unrecognized_keys') return undefined;
  const unknown = issue.keys[0];
  if (!unknown) return undefined;
  const suggestion = closestKey(unknown, keys);
  return suggestion
    ? `Unrecognized key: "${unknown}". Did you mean "${suggestion}"?`
    : `Unrecognized key: "${unknown}"`;
}

function closestKey(written: string, keys: string[]): string | undefined {
  const ranked = keys.map((key) => [key, editDistance(written, key)] as const);
  const [key, distance] = ranked.toSorted((a, b) => a[1] - b[1])[0]!;
  return distance <= 2 ? key : undefined;
}

function editDistance(left: string, right: string): number {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex++) {
    let diagonal = row[0]!;
    row[0] = leftIndex;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex++) {
      const above = row[rightIndex]!;
      row[rightIndex] = Math.min(
        above + 1,
        row[rightIndex - 1]! + 1,
        diagonal + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return row[right.length]!;
}

export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;
export type ProjectConfigInput = z.input<typeof ProjectConfigSchema>;
