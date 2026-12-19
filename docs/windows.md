# Setcast on Windows

## Start a development shell

Use 64-bit Windows PowerShell or Windows Terminal on Windows 11 x64. If Git or FFmpeg
is missing, install it with WinGet. The FFmpeg package includes ffprobe.

```powershell
winget install --id Git.Git --exact
winget install --id Gyan.FFmpeg --exact
```

Open a new terminal so it picks up PATH. If the terminal runs inside an editor, restart
the editor too. From a directory where you keep source code, run

```powershell
git clone https://github.com/razorjack/setcast
Set-Location setcast
.\dev.cmd -Setup
```

Wait for the `Setcast | Node …` line. The launcher opens Windows PowerShell at the
repository root. It uses `RemoteSigned` for that process only. The setup downloads
the standalone Vite+ 0.2.9 archive, verifies its SHA-256, installs Node from
`.node-version` under `%LOCALAPPDATA%\Setcast`, and uses the repository's pinned pnpm
and frozen lockfile. It also installs Playwright Chromium, generates the demo audio
and runs `doctor`. The workspace runs directly from TypeScript.

Use `.\dev.cmd` to open the shell again, or `.\dev.cmd -Setup` after a dependency
or toolchain update. Type `exit` to return to the original shell. This leaves your
usual Node version, PowerShell profile and persistent PATH alone. In a PowerShell
session that already permits local scripts, `.\scripts\windows.ps1 -Setup` and
`.\scripts\windows.ps1` work in the current window.

### Manual setup

If you already manage Node 26.7.0 and standalone Vite+ 0.2.9, check `node --version`
and `vp --version`, then run these commands from the repository root. A global
`npm install -g vite-plus` can select an incompatible test runner.

```powershell
vp install --frozen-lockfile
vp exec setcast browser-install
vp run demo-assets
vp exec setcast doctor
```

## Try it

```powershell
vp run ready
Invoke-Item .\examples\demo\out\smoke.mp4
vp exec setcast preview examples/demo
```

`ready` runs formatting, lint, type checks, tests, dependency checks and a three-second
1080p render. It checks decoded audio and moving video. Open the loopback address printed
by preview in a current Chromium browser. Press Ctrl+C in the terminal to stop it.
Use `vp exec setcast play examples/demo` for recorded playback or
`vp exec setcast live examples/live` for live input. Choose the input in the browser
and allow microphone access when prompted.

To try a separate project, run the following from the clone.

```powershell
vp exec setcast init "..\My Mix" --demo --yes
vp exec setcast validate "..\My Mix"
vp exec setcast render "..\My Mix" --range 0:05-0:08
```

Continue with [your own mix](recorded-projects.md) or [live input](live-input.md).

## Windows details

- Quote paths with spaces on the command line. In YAML use project-relative paths
  such as `audio: assets/my mix.wav` and `plugins: [./plugins/lower-third]`.
  A double-quoted YAML string treats backslashes as escapes. Keep the drive letter
  in the terminal argument that selects the project directory. A relative `--out`
  starts in the current shell directory. A relative `output.file` in YAML starts
  in the project directory.
- Windows PowerShell 5.1 lacks `&&`. Run commands on separate lines. For UTF-8 output
  redirected to a file, use `cmd.exe /d /c "vp exec setcast schema > project.schema.json"`.
  PowerShell 5.1's own `>` writes UTF-16. Use `npm.cmd` if PowerShell blocks `npm.ps1`.
- Use a local NTFS checkout, project and temporary directory. Windows junctions let
  Remotion see new files during a render session and let Chrome find its support files
  under deeply nested pnpm installs. Network shares and redirected temporary folders
  haven't been qualified. Close a player or editor holding an output open if Windows
  refuses to replace it, then retry. Use Ctrl+C for normal cancellation. Forced process
  termination can leave a cache or resume lock. [Check the owning process](browser-renderer.md)
  before removing a stale lock.
- Running the app and the baseline checks works without Developer Mode. Four tests
  need file symlinks and report skips if Windows denies creation. Directory-link tests
  use junctions. The Unix file-mode test is skipped on Windows.
- For repeatable exports, use still art with Quicksilver or use `sterile-tech` for
  a video background. With Quicksilver and video, repeated exports on this Windows
  host produced different decoded pixels across worker counts and runs.
- Software H.264 is the default. Check optional NVIDIA encoding with
  `vp exec setcast doctor --require hardwareEncoding`. The encoder and Chromium's
  graphics backend are independent. See [Windows test results](research/windows-2026-12-15/README.md)
  for the tested driver, Quicksilver video differences and outstanding checks.
