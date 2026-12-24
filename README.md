# Worktrace

A desktop app that notes which apps and pages you use, works out your tasks, and shows the work that
comes back again and again. Everything stays on your computer.

**Status: first version, not finished.** See "Not done yet".

## Run it

Needs Node 22.12 or newer. On a Mac also Apple's Command Line Tools.

    npm install
    npm run demo      # with made-up example data
    npm run native    # once on a Mac: builds the helper that reads the active window
    npm run dev       # the real app

Checks: `npm run check` (lint, types, unit tests), `npm run build && npm run test:app` (opens the app).

## Privacy

- Recorded: app, window title, page address without user info, query and fragment, start and end.
- Never recorded: typing, clipboard, screenshots, page content.
- Private windows, password managers and what you exclude count as hidden time only.
- A browser that does not tell which windows are private is recorded as an app only. That includes Safari and Firefox.
- The window may load no network address. The only exception in the app is Ollama on this computer, off by default.

## Not done yet

- Packaging as an app, with an icon. The permission steps can only be tested after that.
- A trial with real recording, with CPU and memory measured.
- Design review in dark mode and at the smallest window size.
- Windows has not been tried.
- CI, `docs/design.md` and pictures for this file.
- Names from Apple's on-device model.

No licence has been chosen yet.
