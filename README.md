# Binom

A desktop app that notes which apps and pages you use, works out your tasks, and shows the work that
comes back again and again. Everything stays on your computer. (It was called Worktrace before.)

**Early version.** It has been tried on one Mac only (M1, 16 GB). The names of drop-down menus were tested on made-up pages, not yet on real websites.
It records your work, so read [Privacy](#privacy) first: titles and pictures can hold private data of you and of others.

![Today, with example data](docs/pictures/today.png)
![Repeated work, with example data](docs/pictures/repeats.png)

The pictures show made-up data.

## What it does

- **Today**: your day as a timeline and a list of apps and pages. Rename, merge or split the blocks, and it remembers.
- **Understand my tasks** (a switch on Today, off at first, macOS only): Binom follows your clicks while it records, cuts them into tasks, and the local AI describes each one in a sentence. Open a task to see its steps and pictures, or press **Make an SOP**. If you did a task more than once, the SOP marks what is not always done.
- **Tasks** and **Apps**: time for a day or a week.
- **Repeated work**: what came back at least 3 times, with the usual steps. Saves a draft of an SOP (a written work instruction) as Markdown.
- **SOPs**: press **Record a task**, do it once, press Stop. You check the steps and pictures, then get a written SOP that you can edit, approve and save as Markdown with pictures, PDF, and JSON for a later agent. macOS only for now.
- **Let Binom do it** (approved SOPs, macOS only): Binom repeats the steps and asks before each one. It finds a button or field by its exact name on the recorded page and presses it through Accessibility, never at a position. If the name is missing or there twice, or another page is open, it does nothing and hands the step to you. So it does with passwords, keys, lists, unnamed elements, and names that sound like saving, sending, buying, deleting, allowing or signing. Stop is always visible, also as Ctrl+Option+S.
- An icon in the menu bar shows whether it records, with Pause and Pause for 1 hour.

## Privacy

- Recorded: app, window title, page address without user info, query and fragment, start and end.
- Binom does not record your key presses as text, only that a field got text. **But text that you typed can still be saved in two ways:** it can be visible in the pictures, and text typed into the search field of a menu can be saved as an option, name or value of that menu if macOS does not report the field.
- Only while you record a task, or while **Understand my tasks** is on: the name of each button or field you click, that a field got text (never the text), and one picture of the window you click in. For a drop-down menu also its options and the value before and after. If a page does not tell them, macOS reads the text around the menu from the picture, on your Mac, and never in a field you can type in. No picture of private windows, password managers, password fields or what you exclude.
- The pictures show whatever the window shows, so they can hold data of your clients. They stay on your computer.
- Pictures of tasks that Binom noticed go after 7 days (or 1, or 30) and take at most 2 GB. Pictures of an SOP or a task you recorded yourself stay until you delete them.
- You see all pictures before the SOP is written, and can delete them or cover parts for good.
- When Binom repeats an SOP, a log on your computer keeps which step was done by whom. The texts you gave for the fields are not kept.
- Private windows, password managers and what you exclude count as hidden time only.
- Pauses after 3 minutes without input, and when the computer is locked or sleeps.
- Stored in one file that only you can read. Kept for 90 days, or 30, or forever. You can delete the last hour or everything.
- When a new version changes the data file, it keeps a copy of the old one for 14 days. "Delete" removes that too.
- No account, no telemetry. The internet is used for one thing only: loading the local AI from huggingface.co, once, after you click its button.

### Local AI

Optional, for Macs with Apple silicon. It describes your tasks, adds a purpose and reasons to an SOP and guesses the names of buttons that have none, always marked "please check". It cannot
add, drop or reorder a step. Without it the SOP still has every step. It can also suggest task names while the Mac is plugged in and not in use (off by default).
It looks at noticed tasks when you have not touched the Mac for 30 seconds and the battery is not below 30 %, or when you press **Look at them now**.

Model: Qwen3.5 4B (Apache 2.0, 3.4 GB). Runner: llama.cpp (MIT), inside the app, only on 127.0.0.1, only while needed. An SOP with 6 steps took about 33 seconds on an
M1 with 16 GB. `node scripts/models/compare.mjs` repeats the comparison that chose it, and `scripts/models/stories.mjs` tests its descriptions.

## Run it

Needs Node 22.12 or newer, and on a Mac Apple's Command Line Tools.

| Command | What it does |
|---|---|
| `npm install` | gets the tools |
| `npm run demo` | opens it with example data |
| `npm run dev` | opens it for development |
| `npm run package` | builds the app into `dist` |
| `npm run dist` | builds an installer |
| `npm run check` | lint, types and unit tests |
| `npm run build && npm run test:app` | opens the app and clicks through it |

## Systems

| | Window titles | Pages in browsers |
|---|---|---|
| macOS 13 or newer | after you allow Accessibility | Chrome, Edge, Brave, Vivaldi, Comet, Arc, Opera, after you allow each |
| Windows | yes | app name only |
| Linux with X11 | yes | app name only |

**Only macOS has been tried so far.** The code for Windows and Linux is there and still needs a first real test. Linux with Wayland is not supported.

On a Mac, turn on Binom under System Settings, Privacy & Security, Accessibility. Without it, only app names are recorded, and tasks cannot be recorded.
Pictures also need Screen Recording. Without it you get the steps as text.

### Signing

macOS ties permissions to the signature of an app. `npm run package` therefore signs with a self-made certificate named
**Binom Local Signing** from your login keychain, so that macOS sees each build as the same app. Without it the build stops.

- To make one: Keychain Access, Certificate Assistant, Create a Certificate, with that name, type **Self Signed Root**, purpose **Code Signing**.
- Or build without one: `BINOM_SIGN=adhoc npm run package`. Then macOS forgets the permissions with each new build: remove Binom from the list and add it again.

The certificate is good for your own Mac only. Never put its key into the repository.

## Licence

No licence has been chosen yet. You can read the code here, but there is no permission yet to reuse it.
Parts by others keep their own licences: see [docs/third-party.md](docs/third-party.md).

More about how it works in [docs/design.md](docs/design.md).
