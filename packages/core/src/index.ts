export {
  BANDS,
  BIN_COUNT,
  BIN_HIGH_HZ,
  BIN_LOW_HZ,
  FEATURE_SOURCES,
  HISTORY_SECONDS,
  SILENCE,
  WAVE_POINTS,
  WAVE_SECONDS,
  bandEnergy,
  bandLevel,
  historyTimes,
  scaleLevel,
  logBins,
  rms,
  sampleBins,
  segmentedLevel,
  silentAnalyzer,
  softLimit,
  spectrumFeatures,
  waveSlice,
  type AudioAnalyzer,
  type AudioFeatures,
  type FeatureSource,
  type Pcm,
  type Spectrum,
  type Wave,
} from './audio/audio.ts';
export {
  BPM_RANGE,
  HOP_SECONDS,
  estimateBeatOffset,
  detectSections,
  computeEnvelope,
  estimateBpm,
  nearestBeat,
  snapToBeats,
  summarizeEnvelope,
  travelAt,
  travelOf,
  TRAVEL_STEP,
  type DraftAnnotation,
  type Envelope,
  type SectionOptions,
  type SetEnvelope,
  type SetTravel,
} from './audio/analysis.ts';
export {
  OutputSchema,
  PANEL_DEFAULTS,
  PanelSchema,
  ProjectConfigSchema,
  type ExportProfile,
  type GraphicsBackend,
  type HardwareAcceleration,
  type OutputConfig,
  type ProjectConfig,
  type ProjectConfigInput,
  type VideoBitrate,
  type X264Preset,
} from './config.ts';
export { requireConfigName } from './config-file.ts';
export { TimeSchema } from './time-schema.ts';
export { GpuCanvasConfigSchema, type GpuCanvasConfig } from './gpu.ts';
export {
  BEAT_HOPS_PER_SECOND,
  BEAT_WINDOW_HOPS,
  BeatRangeSchema,
  BeatTrackingSchema,
  validBeatRange,
  type BeatRange,
  type BeatTrackingConfig,
  type BeatOnset,
} from './audio/beat.ts';
export { estimateBeat, type BeatEstimate } from './audio/beat-estimate.ts';
export { BeatTracker, type BeatTrackingState } from './audio/beat-tracker.ts';
export { normalizeMix, compileMix, readMixDocument, mixWarnings } from './mix/mix.ts';
export {
  MixInputSchema,
  MixTimeSchema,
  ANNOTATION_KINDS,
  SECTION_KINDS,
  type MixDocument,
  type MixAuthoring,
  type Annotation,
  type Play,
  type Recording,
  type Contribution,
  type Listing,
  type FocusDirective,
  type EvidenceSource,
  type Scope,
  type Origin,
  type SectionKind,
} from './mix/mix-schema.ts';
export { importers } from './importers/index.ts';
export { cueImporter } from './importers/cue.ts';
export { plainImporter } from './importers/plain.ts';
export {
  importPlays,
  recognizes,
  type ImportedPlay,
  type ImportSource,
  type Importer,
  type ListedImporter,
} from './importers/importer.ts';
export {
  CURVES,
  ModPatchSchema,
  ModRouteSchema,
  ModSourceSchema,
  TIMELINE_SOURCES,
  controlTargets,
  evaluateModulation,
  evaluateRoute,
  modulationAt,
  isAudioSource,
  modulationVars,
  parseSource,
  readsAudio,
  type BandSource,
  type ControlSource,
  type Curve,
  type CustomKind,
  type ModContext,
  type ModRoute,
  type ModRouteInput,
  type ModSource,
  type ParsedSource,
  type TimelineSource,
} from './modulation.ts';
export {
  clamp,
  ease,
  impulse,
  interpolate,
  lerp,
  rampUp,
  spring,
  type Easing,
  type InterpolateOptions,
  type SpringConfig,
} from './motion.ts';
export {
  ConfigError,
  SetcastError,
  describeValue,
  errorMessage,
  zodIssues,
  type Issue,
} from './errors.ts';
export {
  sceneAppearance,
  type ResolvedProject,
  type ResolvedLiveProject,
  type SceneAppearance,
  type SceneProject,
} from './project.ts';
export { extendTheme, type Theme } from './theme.ts';
export { Registry } from './registry.ts';
export {
  SECONDS_CAP,
  beatVars,
  stageData,
  stageVars,
  playVars,
  tracklistRowVars,
  tracklistVars,
  travelVars,
} from './stage.ts';
export {
  TRACKLIST_DEFAULTS,
  TRACKLIST_GLIDE_SECONDS,
  TracklistSchema,
  TracklistCountsSchema,
  resolveTracklist,
  tracklistView,
  type TracklistInput,
  type TracklistRow,
  type TracklistRowState,
  type TracklistView,
  type TracklistCounts,
  type TracklistCountsInput,
} from './mix/tracklist.ts';
export {
  AnnouncementSchema,
  AnnouncementsSchema,
  BRAND_POSITIONS,
  BrandingSchema,
  LOGO_HEIGHT,
  LOGO_WIDTH,
  MESSAGE_FADE_SECONDS,
  endAnnouncement,
  logoEnlargement,
  messageAt,
  messageLayout,
  showsIdentity,
  type Announcement,
  type BrandMessage,
  type BrandPosition,
  type Branding,
  type BrandingInput,
} from './branding.ts';
export { lightLayers, type LightOptions } from './lights.ts';
export {
  heightAt,
  reliefField,
  spectrumBand,
  spectrumLift,
  type ReliefField,
  type SpectrumBand,
} from './ridgeline.ts';
export {
  REFERENCE_LUMA,
  artBehind,
  backgroundKind,
  hasImageBackground,
  backgroundVars,
  backgroundWarnings,
  coverCrop,
  currentBackground,
  enlargement,
  measureBackground,
  resolveFit,
  type ArtBehind,
  type ArtGrid,
  type BackgroundFit,
  type BackgroundStats,
  type CalmAnchor,
  type CalmArea,
  type FrameArea,
  type FramePoint,
  type MeasuredArt,
  type Size,
} from './background.ts';
export {
  IMAGE_EXTENSIONS,
  VIDEO_EXTENSIONS,
  fileExtension,
  isVideoFile,
  requireStillFormat,
  requireVideoOutput,
  type StillFormat,
} from './export/file-types.ts';
export {
  formatChapterTime,
  formatDuration,
  formatFileTime,
  formatTime,
  formatTimecode,
  hms,
  microseconds,
  parseTime,
  toSeconds,
} from './time.ts';
export {
  Timeline,
  lastAnnotations,
  nextAnnotations,
  sinceAnnotation,
  untilAnnotation,
  type MixState,
  type CurrentPlay,
  type ContributionRun,
  type Section,
} from './mix/timeline.ts';
export {
  MIN_CHAPTERS,
  MIN_CHAPTER_SECONDS,
  chapterList,
  chapterProblems,
  chapters,
  youtubeDescription,
  type Chapter,
} from './mix/chapters.ts';
export {
  MyceliumConfigSchema,
  SpillConfigSchema,
  BloomConfigSchema,
  ConstellationConfigSchema,
  FieldConfigSchema,
  MetersConfigSchema,
  OscilloscopeConfigSchema,
  OverviewConfigSchema,
  RadialConfigSchema,
  RidgelineConfigSchema,
  SpectrogramConfigSchema,
  SpectrumConfigSchema,
  TunnelConfigSchema,
  VectorscopeConfigSchema,
  drawsWholeSet,
  numberSetting,
  wholeNumberSetting,
  resolveVisualizerConfig,
  resolveVisualizerConfigs,
  visualizers,
  type MyceliumConfig,
  type SpillConfig,
  type BloomConfig,
  type ConstellationConfig,
  type FieldConfig,
  type MetersConfig,
  type OscilloscopeConfig,
  type OverviewConfig,
  type RadialConfig,
  type RidgelineConfig,
  type SpectrogramConfig,
  type SpectrumConfig,
  type TunnelConfig,
  type VectorscopeConfig,
  type VisualizerConfig,
  type VisualizerInput,
  type VisualizerSpec,
} from './visualizers.ts';

export {
  CrtConfigSchema,
  GLITCH_TRIGGERS,
  GRADE_LOOKS,
  GlitchConfigSchema,
  GradeConfigSchema,
  GrainConfigSchema,
  HazeConfigSchema,
  SignalConfigSchema,
  VhsConfigSchema,
  EffectScopeSchema,
  effectNames,
  effectRoutes,
  effectSchema,
  effects,
  readsTravel,
  resolveEffectConfig,
  resolveEffectConfigs,
  selectEffects,
  strengthTarget,
  type EffectConfig,
  type EffectInput,
  type CrtConfig,
  type EffectSpec,
  type GlitchConfig,
  type GlitchTrigger,
  type GradeConfig,
  type GradeLook,
  type GrainConfig,
  type HazeConfig,
  type SignalConfig,
  type VhsConfig,
} from './effects.ts';
export {
  BURST_SPACING_SECONDS,
  BURST_SLOT_SECONDS,
  ONSET_BURST_SECONDS,
  hash,
  random,
  randomInt,
  rollOffset,
  slotAt,
  spacedEvents,
  startsBurst,
  tornRows,
  type TornRow,
} from './effect-random.ts';
export { pcmAnalyzer, coversPcmLookback, type PcmWindow } from './audio/pcm.ts';
export { FFT_SIZE } from './audio/spectrum.ts';
export { framesWithinMix } from './mix/frame-time.ts';

export {
  resolveFrameRange,
  splitFrameRange,
  resolveChunkSeconds,
  type FrameRange,
} from './export/render-range.ts';

export type {
  EncodingOptions,
  Exporter,
  RenderStage,
  RenderReport,
  RenderProgress,
  RenderRuntime,
  RuntimeReport,
  RenderOptions,
  RenderResult,
  StillOptions,
  StillResult,
} from './export/export.ts';
export { defaultStillTime, exportSettings, type ExportSettings } from './export/export.ts';

export { LiveConfigSchema, type LiveConfig } from './live/live-config.ts';
export {
  TEST_PATTERNS,
  TestPatternSchema,
  TestPatternPresetSchema,
  testPatternPhase,
  type TestPatternConfig,
  type TestPatternPreset,
} from './live/test-pattern.ts';
export { SceneSelectionSchema, type SceneSelection } from './live/scene-selection.ts';
export {
  SessionHeaderSchema,
  SessionEventSchema,
  readSession,
  replayEvents,
  type SessionHeader,
  type SessionEvent,
} from './live/journal.ts';

export {
  CUE_KINDS,
  CUE_WINDOW_SECONDS,
  MAX_CUE_KINDS,
  MAX_CUES,
  MAX_CUE_DATA_BYTES,
  MAX_CUE_KIND_LENGTH,
  CueDataSchema,
  cueDataProblem,
  cueProblem,
  cueKindSchema,
  readCueKind,
  withCue,
  retainCues,
  withoutTiedSections,
  liveMixState,
  type CueKind,
  type CueData,
  type CueRefusal,
  type LiveCue,
} from './live/cues.ts';

export {
  ExternalEventSchema,
  MAX_CREDIT_TEXT_LENGTH,
  MAX_EVENT_BYTES,
  MAX_EVENT_ID_LENGTH,
  readExternalEvent,
  type ExternalEvent,
} from './live/events.ts';

export {
  PerformanceSchema,
  PerformanceRampSchema,
  PerformanceEventSchema,
  AutomationSchema,
  CONTROL_COUNT,
  DEFAULT_PERFORMANCE,
  performanceAt,
  rampAt,
  controlLevel,
  withControl,
  performanceAnalyzer,
  nextBar,
  type PerformanceState,
  type PerformanceEvent,
} from './live/performance.ts';

export { SequenceSchema, type SceneSequence } from './live/sequence.ts';

export {
  ProjectionSchema,
  VenueSchema,
  type Projection,
  type ProjectionPoint,
  type Venue,
} from './live/projection.ts';

export {
  EnergySelectionSchema,
  EnergyBandSchema,
  type EnergySelection,
  type EnergyBand,
} from './live/sequence.ts';

export {
  configurationSchema,
  CONFIGURATION_SCHEMA_KINDS,
  type ConfigurationSchemaKind,
} from './diagnostics/configuration-schema.ts';

export {
  MIDI_ACTIONS,
  DEFAULT_MIDI,
  MidiMappingSchema,
  MidiConfigSchema,
  MidiProfileSchema,
  midiMessage,
  midiKey,
  learnMidiMapping,
  parseMidiAction,
  MidiActionSchema,
  controlActionLevel,
  isLevelAction,
  type MidiAction,
  type ParsedMidiAction,
  type MidiMessage,
  type MidiMapping,
  type MidiConfig,
  type MidiProfile,
} from './live/midi.ts';

export { MidiControlBuffer, type MidiControl } from './live/midi-buffer.ts';

export type {
  RendererName,
  RendererFeature,
  RendererCapabilities,
} from './diagnostics/renderer-capabilities.ts';

export {
  RENDERER_FEATURES,
  diagnosticOptions,
  type DiagnosticSettings,
  rendererReadiness,
  type RendererDiagnosticOptions,
  type RendererCheck,
  type RendererReadiness,
  type RendererDiagnosticReport,
} from './diagnostics/renderer-diagnostics.ts';

export {
  rendererCompatibility,
  type RendererCompatibilityOptions,
  type RendererCompatibilityIssue,
} from './diagnostics/renderer-compatibility.ts';

export {
  PluginsSchema,
  isPackagePath,
  pluginAssets,
  type EffectDefinition,
  type ImporterDefinition,
  type PackageDefinition,
  type PluginAsset,
  type ResolvedEffectPlugin,
  type ResolvedPlugin,
  type ResolvedVisualizerPlugin,
  type ThemeDefinition,
  type VisualizerDefinition,
} from './plugins.ts';
