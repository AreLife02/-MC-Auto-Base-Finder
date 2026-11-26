# Verifying the project without paid GitHub Actions minutes

GitHub-hosted runners for this private repository currently fail before any step runs
(job annotation: *recent account payments have failed or your spending limit needs to be
increased*). That is a billing setting; the code cannot change it. These are the ways to get
the same verification at no cost, from most to least convenient.

## 1. One command on your own PC (recommended)

Requirements: Node.js 22+ (x64) and npm.

```powershell
npm run verify            # npm ci, typecheck + syntax check of every main-process module, Vitest, Vite build
npm run verify -- --dist  # the same, plus the Windows NSIS installer (release\*.exe)
```

A summary is written to `verify-report.txt` (git-ignored). `build-windows.bat` does the same
for non-developers and opens the `release` folder when it succeeds.

## 2. Self-hosted GitHub runner (free)

Register your own Windows PC under Settings → Actions → Runners (labels: self-hosted, windows,
x64), then run **Self-hosted verification (manual)** from the Actions tab. It runs the same
command and uploads `verify-report.txt`. Self-hosted jobs do not use hosted-runner minutes, but
it is **not verified** whether GitHub also pauses them while account payments are failing.
Only use a self-hosted runner for a private repository you control.

## 3. Make the repository public

Hosted runners are free for public repositories. This exposes the source code, so it is the
owner's decision and is not recommended while the project contains unreleased work.

## 4. Mirror to another free CI

Pushing the code to a third-party CI (GitLab, Codeberg, ...) would work technically, but copies
the source to another service; not set up here.

## What no automated check proves

Passing `npm run verify` shows the code type-checks, the unit tests pass, and the renderer and
installer build. It does not prove that Microsoft sign-in, DPAPI encryption on a real Windows
profile, movement, discovery, or multi-bot load work on a real Minecraft server, or that the
installer installs and upgrades cleanly on a clean Windows 11 machine.
