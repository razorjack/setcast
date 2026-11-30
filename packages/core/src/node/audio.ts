import { spawn } from 'node:child_process';
import { open, type FileHandle } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  EnvelopeReader,
  HOP_SECONDS,
  summarizeEnvelope,
  travelOf,
  type Envelope,
} from '../audio/analysis.ts';
import type { Pcm } from '../audio/audio.ts';
import type { ResolvedProject } from '../project.ts';
import { readsTravel } from '../effects.ts';
import { drawsWholeSet } from '../visualizers.ts';
import { Resampler } from './resampler.ts';
import { SetcastError } from '../errors.ts';

/** Analysis rate. 22.05 kHz holds everything section and beat detection look at, at half the work. */
export const ANALYSIS_RATE = 22050;

/**
 * Decodes `file` to mono samples at `rate`. ffmpeg does the work when it is on PATH, which covers
 * every format and streams rather than holding the encoded file in memory; without it, PCM WAV
 * is still read directly, so a freshly scaffolded project works out of the box.
 */
export async function decodeMono(file: string, rate = ANALYSIS_RATE): Promise<Pcm> {
  const samples = new Samples();
  await streamMono(file, rate, (chunk) => samples.push(chunk));
  return { samples: samples.done(), sampleRate: rate };
}

type Consume = (samples: Float32Array) => void;

async function streamMono(file: string, rate: number, consume: Consume): Promise<void> {
  if (!Number.isFinite(rate) || rate <= 0) throw new RangeError('Sample rate must be positive.');
  if (await ffmpegPcm(file, rate, consume)) return;
  const wav = await inspectWav(file, rate, consume);
  if (wav.decoded) return;
  if (wav.unsupportedFormat) {
    throw new SetcastError(
      `${basename(file)} is ${wav.unsupportedFormat}`,
      'Without ffmpeg only 16/24/32-bit PCM or 32-bit float WAV works. Install ffmpeg, or re-export the file.',
    );
  }
  throw new SetcastError(
    `Cannot decode ${basename(file)}`,
    'Install ffmpeg so Setcast can read this format (brew install ffmpeg on macOS, or the ffmpeg package of your Linux distribution). Without ffmpeg only PCM WAV (16/24/32-bit or float) works.',
  );
}

/** Offline analysis stores only energy hops, regardless of the decoded audio length. */
export async function readEnvelope(
  file: string,
  rate = ANALYSIS_RATE,
  hop = HOP_SECONDS,
): Promise<Envelope> {
  const reader = new EnvelopeReader(rate, hop);
  await streamMono(file, rate, (samples) => reader.push(samples));
  return reader.done();
}

/**
 * A rate that holds the bass and low mids, which is all the set's envelope (drawn seconds per
 * point) and its travel (averaged over half a second) need.
 */
const SET_ENERGY_RATE = 4000;
const SET_ENERGY_HOP_SECONDS = 0.05;

/** Whether rendering `project` needs the whole set's audio read first (`readWholeSet`). */
export const readsWholeSet = (project: ResolvedProject): boolean =>
  drawsWholeSet(project) || readsTravel(project);

/**
 * `project` with what it reads from the whole set filled in: `envelope` when a visualizer draws
 * the whole set, `travel` when its CSS reads `--travel-*`. One coarse pass over the audio serves
 * both.
 */
export async function readWholeSet(
  project: ResolvedProject,
  projectDir: string,
): Promise<ResolvedProject> {
  const file = join(projectDir, project.audio);
  const energy = await readSetEnergy(file);
  const envelope = drawsWholeSet(project) ? summarizeEnvelope(energy) : null;
  const travel = readsTravel(project) ? travelOf(energy) : null;
  return { ...project, envelope, travel };
}

export function readSetEnergy(file: string): Promise<Envelope> {
  return readEnvelope(file, SET_ENERGY_RATE, SET_ENERGY_HOP_SECONDS);
}

/** False when ffmpeg is not installed. Anything else it reports is an error worth showing. */
function ffmpegPcm(file: string, rate: number, consume: Consume): Promise<boolean> {
  const args = ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(rate), '-'];
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn('ffmpeg', args);
    const samples = new PcmBytes(consume);
    let stderr = '';
    ffmpeg.stdout.on('data', (chunk: Buffer) => samples.push(chunk));
    ffmpeg.stderr.on('data', (chunk: Buffer) => (stderr += chunk));
    ffmpeg.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') resolve(false);
      else reject(error);
    });
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve(true);
        return;
      }
      reject(
        new SetcastError(
          `ffmpeg could not read ${basename(file)}`,
          stderr.trim().split('\n')[0] ?? 'It exited without a message.',
        ),
      );
    });
  });
}

/** Splits arbitrary byte chunks into complete PCM samples, preserving partial floats. */
class PcmBytes {
  private carry = Buffer.alloc(0);
  private readonly consume: Consume;
  constructor(consume: Consume) {
    this.consume = consume;
  }
  push(chunk: Buffer): void {
    const bytes = this.carry.length ? Buffer.concat([this.carry, chunk]) : chunk;
    const count = Math.floor(bytes.length / 4);
    this.carry = Buffer.from(bytes.subarray(count * 4));
    const samples = new Float32Array(count);
    for (let index = 0; index < count; index++) samples[index] = bytes.readFloatLE(index * 4);
    this.consume(samples);
  }
}

/** The explicit decodeMono API returns PCM; rendering and analysis use readEnvelope instead. */
class Samples {
  private floats = new Float32Array(1 << 20);
  private length = 0;
  push(samples: Float32Array): void {
    if (this.length + samples.length > this.floats.length) {
      const grown = new Float32Array(
        Math.max(this.floats.length * 2, this.length + samples.length),
      );
      grown.set(this.floats);
      this.floats = grown;
    }
    this.floats.set(samples, this.length);
    this.length += samples.length;
  }
  done(): Float32Array {
    return this.floats.subarray(0, this.length);
  }
}

const PCM = 1;
const FLOAT = 3;
const EXTENSIBLE = 0xfffe;
const CHUNK_FRAMES = 1 << 16;

/**
 * Null when `file` is not a RIFF/WAVE holding integer or float PCM. The data chunk is streamed
 * in pieces and resampled on the way, so a two-hour WAV never sits in memory as a whole.
 */
export async function readWav(file: string, rate: number): Promise<Float32Array | null> {
  const samples = new Samples();
  const result = await inspectWav(file, rate, (chunk) => samples.push(chunk));
  return result.decoded ? samples.done() : null;
}

interface WavInspection {
  decoded: boolean;
  unsupportedFormat?: string;
}

async function inspectWav(file: string, rate: number, consume: Consume): Promise<WavInspection> {
  const fileHandle = await open(file);
  try {
    const { size } = await fileHandle.stat();
    const readAt = readerFor(fileHandle, size);
    const wav = await readWavInfo(readAt, size);
    if (!wav) return { decoded: false };
    if ('unsupportedFormat' in wav) {
      return { decoded: false, unsupportedFormat: wav.unsupportedFormat };
    }

    await decodeWavData(readAt, wav, rate, consume);
    return { decoded: true };
  } finally {
    await fileHandle.close();
  }
}

type ReadAt = (offset: number, length: number) => Promise<Buffer>;

interface WavInfo {
  channels: number;
  sampleRate: number;
  bytesPerSample: number;
  data: { offset: number; length: number };
  readSample: SampleReader;
}

interface UnsupportedWav {
  unsupportedFormat: string;
}

function readerFor(fileHandle: FileHandle, size: number): ReadAt {
  return async (offset, length) => {
    const buffer = Buffer.alloc(Math.max(0, Math.min(length, size - offset)));
    await fileHandle.read(buffer, 0, buffer.length, offset);
    return buffer;
  };
}

async function readWavInfo(readAt: ReadAt, size: number): Promise<WavInfo | UnsupportedWav | null> {
  const header = await readAt(0, 12);
  if (header.length < 12 || tag(header, 0) !== 'RIFF' || tag(header, 8) !== 'WAVE') return null;

  let format = 0;
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let data: WavInfo['data'] | undefined;

  for (let offset = 12; offset + 8 <= size;) {
    const chunkHeader = await readAt(offset, 8);
    const chunk = tag(chunkHeader, 0);
    const length = chunkHeader.readUInt32LE(4);

    if (chunk === 'fmt ') {
      ({ format, channels, sampleRate, bits } = await readFormat(readAt, offset + 8, length));
    }
    if (chunk === 'data') {
      data = { offset: offset + 8, length: Math.min(length, size - offset - 8) };
    }

    offset += 8 + length + (length % 2);
  }

  if (!data || !channels || !sampleRate) return null;
  const readSample = sampleReader(format, bits);
  if (!readSample) return { unsupportedFormat: wavFormat(format, bits) };

  return { channels, sampleRate, bytesPerSample: bits / 8, data, readSample };
}

function wavFormat(format: number, bits: number): string {
  if (format === PCM) return `${bits}-bit PCM`;
  if (format === FLOAT) return `${bits}-bit float WAV`;
  if (format === 2) return 'Microsoft ADPCM WAV';
  if (format === 6) return 'µ-law WAV';
  if (format === 7) return 'A-law WAV';
  if (format === 17) return 'IMA ADPCM WAV';
  return `unsupported WAV format ${format}`;
}

async function readFormat(readAt: ReadAt, offset: number, length: number) {
  const body = await readAt(offset, Math.min(length, 40));
  if (body.length < 16) return { format: 0, channels: 0, sampleRate: 0, bits: 0 };

  let format = body.readUInt16LE(0);
  const channels = body.readUInt16LE(2);
  const sampleRate = body.readUInt32LE(4);
  const bits = body.readUInt16LE(14);
  // Extensible headers carry the real format as the first two bytes of a GUID.
  if (format === EXTENSIBLE && body.length >= 26) format = body.readUInt16LE(24);

  return { format, channels, sampleRate, bits };
}

async function decodeWavData(
  readAt: ReadAt,
  wav: WavInfo,
  outputRate: number,
  consume: Consume,
): Promise<void> {
  const frameBytes = wav.bytesPerSample * wav.channels;
  const frames = Math.floor(wav.data.length / frameBytes);
  const resampler = new Resampler(frames, wav.sampleRate, outputRate);

  for (let frame = 0; frame < frames; frame += CHUNK_FRAMES) {
    const count = Math.min(CHUNK_FRAMES, frames - frame);
    const chunk = await readAt(wav.data.offset + frame * frameBytes, count * frameBytes);
    const samples = resampler.push(toMono(chunk, wav.channels, wav.bytesPerSample, wav.readSample));
    consume(samples);
  }

  consume(resampler.done());
}

const tag = (buffer: Buffer, offset: number) => buffer.toString('latin1', offset, offset + 4);

type SampleReader = (data: Buffer, offset: number) => number;

/** How to read one sample as -1..1, or null for a format this reader does not know. */
function sampleReader(format: number, bits: number): SampleReader | null {
  if (format === FLOAT && bits === 32) return (bytes, offset) => bytes.readFloatLE(offset);
  if (format !== PCM) return null;
  if (bits === 16) return (bytes, offset) => bytes.readInt16LE(offset) / 0x8000;
  if (bits === 24) return (bytes, offset) => bytes.readIntLE(offset, 3) / 0x800000;
  if (bits === 32) return (bytes, offset) => bytes.readInt32LE(offset) / 0x80000000;
  return null;
}

function toMono(
  chunk: Buffer,
  channels: number,
  bytesPerSample: number,
  readSample: SampleReader,
): Float32Array {
  const frames = Math.floor(chunk.length / (bytesPerSample * channels));
  const mono = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) {
      sum += readSample(chunk, (frame * channels + channel) * bytesPerSample);
    }
    mono[frame] = sum / channels;
  }
  return mono;
}
