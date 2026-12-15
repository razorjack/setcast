import { pluginCompositionEntry, type PluginEntry } from './plugin-entry.ts';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { bundle } from '@remotion/bundler';
import { ensureBrowser, selectComposition } from '@remotion/renderer';
import { launchChrome } from './browser.ts';
import {
  readMixDocument,
  SetcastError,
  type GraphicsBackend,
  type ResolvedProject,
  type RuntimeReport,
} from '@setcast/core';
import { observeRenderBrowser, projectPlugins } from '@setcast/core/node';
import type { RenderProgress } from './index.ts';
import { checkLocalServer } from './local-server.ts';
import { ENTRY, PACKAGE_ROOT } from './paths.ts';
import { probeAudio } from './probe.ts';
import { graphicsOptions } from './graphics.ts';

type Options = { projectDir: string; gl?: GraphicsBackend; onRuntime?: RuntimeReport };
type Report = (progress: RenderProgress) => void;
type Browser = Awaited<ReturnType<typeof launchChrome>>['browser'];
type Composition = Awaited<ReturnType<typeof selectComposition>>;
type Resources = { serveUrl: string; puppeteerInstance: Browser };
const sessions = new AsyncLocalStorage<RenderSession>();

/** Reuses preparation for a batch and closes its browser and temporary bundles on every exit. */
export async function withRenderSession<T>(task: () => Promise<T>): Promise<T> {
  if (sessions.getStore()) return task();
  const session = new RenderSession();
  try {
    return await sessions.run(session, task);
  } finally {
    await session.close();
  }
}

export function currentSession(): RenderSession {
  const session = sessions.getStore();
  if (!session) throw new Error('Renderer preparation needs an active session.');
  return session;
}

class RenderSession {
  private readonly resources = new Map<string, Promise<Resources>>();
  private readonly compositions = new WeakMap<ResolvedProject, Map<string, Promise<Composition>>>();
  private readonly closeBrowsers = new Set<() => Promise<void>>();
  private readonly bundles = new Set<string>();

  async prepare(project: ResolvedProject, options: Options, report: Report) {
    const key = JSON.stringify([options.projectDir, options.gl, projectPlugins(project)]);
    let compositions = this.compositions.get(project);
    if (!compositions) {
      compositions = new Map();
      this.compositions.set(project, compositions);
    }
    if (!compositions.has(key)) {
      readMixDocument(project.mix);
      await probeAudio(project, options.projectDir);
    }
    if (!this.resources.has(key)) this.resources.set(key, this.start(project, options, report));
    const resources = await this.resources.get(key)!;
    if (options.onRuntime) await observeBrowser(resources.puppeteerInstance, options.onRuntime);
    if (!compositions.has(key))
      compositions.set(
        key,
        selectComposition({
          ...resources,
          id: 'setcast',
          inputProps: project,
          chromiumOptions: graphicsOptions(options.gl),
        }),
      );
    return { ...resources, composition: await compositions.get(key)! };
  }

  private async start(
    project: ResolvedProject,
    options: Options,
    report: Report,
  ): Promise<Resources> {
    await checkLocalServer();
    const browserExecutable = await browserAvailable(report);
    let entry: PluginEntry = {
      entryPoint: ENTRY,
      webpackOverride: (config) => config,
      configFile: null,
    };
    const plugins = projectPlugins(project);
    if (plugins.length) {
      const directory = await mkdtemp(join(tmpdir(), 'setcast-plugins-'));
      this.bundles.add(directory);
      entry = await pluginCompositionEntry(options.projectDir, plugins, directory);
    }
    const serveUrl = await bundle({
      entryPoint: entry.entryPoint,
      webpackOverride: entry.webpackOverride,
      rootDir: PACKAGE_ROOT,
      publicDir: process.platform === 'win32' ? null : options.projectDir,
      symlinkPublicDir: true,
      onProgress: (percent) => report({ stage: 'bundle', progress: percent / 100 }),
    });
    if (!/^https?:/.test(serveUrl)) {
      this.bundles.add(serveUrl);
      // Remotion copies publicDir on Windows. A junction keeps later jobs in the
      // session up to date without copying the master and prior exports.
      if (process.platform === 'win32')
        await symlink(options.projectDir, join(serveUrl, 'public'), 'junction');
    }
    const { browser, close } = await launchChrome(browserExecutable, options.gl);
    this.closeBrowsers.add(close);
    return { serveUrl, puppeteerInstance: browser };
  }

  async close(): Promise<void> {
    try {
      await Promise.all([...this.closeBrowsers].map((close) => close()));
    } finally {
      await Promise.all(
        [...this.bundles].map((path) => rm(path, { recursive: true, force: true })),
      );
    }
  }
}

async function observeBrowser(browser: Browser, report: RuntimeReport) {
  const page = await browser.newPage({
    context: () => null,
    logLevel: 'error',
    indent: false,
    pageIndex: 0,
    onBrowserLog: null,
    onLog: () => {},
  });
  try {
    report(await page.evaluate(observeRenderBrowser));
  } finally {
    await page.close();
  }
}

async function browserAvailable(report: Report) {
  let downloadingBrowser = false;
  let browser;
  try {
    browser = await ensureBrowser({
      onBrowserDownload: () => {
        downloadingBrowser = true;
        report({ stage: 'browser', progress: 0 });
        return {
          version: null,
          onProgress: ({ percent }) => report({ stage: 'browser', progress: percent }),
        };
      },
    });
  } catch (cause) {
    if (!downloadingBrowser) throw cause;
    throw new SetcastError(
      'Cannot download Chrome Headless Shell',
      "Check your internet connection. Delete the renderer package's node_modules/.remotion directory to retry the download.",
      { cause, exitCode: 1 },
    );
  }
  report({ stage: 'browser', progress: 1 });
  return 'path' in browser ? browser.path : null;
}
