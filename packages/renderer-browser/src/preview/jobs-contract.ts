import type { ExportSettings, RenderProgress, RenderRuntime } from '@setcast/core';

export interface PreviewExportOptions {
  directory: string;
  settings?: ExportSettings;
}
export interface PreviewExportRequest {
  kind?: 'video' | 'reference';
  revision: number;
  first: number;
  last: number;
  /** The effects toggled in the preview, or null for the project's own. */
  effects?: string[] | null;
}
export interface PreviewExportJob extends PreviewExportRequest {
  kind: 'video' | 'reference';
  effects: string[] | null;
  referenceRuntime?: { chromium: string; bundle: string };
  id: string;
  status: 'queued' | 'running' | 'complete' | 'cancelled' | 'failed';
  fps: number;
  title: string;
  filename: string;
  progress: RenderProgress | null;
  runtime: RenderRuntime[];
  error: string | null;
}
export interface PreviewExportsState {
  token: string;
  directory: string;
  jobs: PreviewExportJob[];
}
