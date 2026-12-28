# Decisions

**Goal.** Show a person which work comes back again and again, with evidence, so that they can write it down or automate it.

**Titles through Accessibility, not Screen Recording.** On a Mac both can give window titles. Screen Recording would let
the app take pictures, which the plain log never does. It is asked for only when the user wants pictures of recorded or noticed tasks. So a small Objective-C helper reads the title through Accessibility.

**Pages in two ways.** With Accessibility alone, the front window of Chrome, Brave and Comet tells its title and address
(`AXTitle`, `AXDocument`). In all languages a private window has a title that ends with a bracket, checked in the language
files of these browsers, and only a title that clearly looks normal counts. Chrome, Edge, Brave, Vivaldi, Comet, Arc and Opera
also tell title, address and mode by AppleScript, after a question of macOS for each browser. If that is allowed it goes first,
because it names the mode. Today shows every missing permission at once, each with its button.

**If unsure, record less.** A browser that cannot say whether a window is private counts as an app only: no title, no address.
That covers Safari, Firefox, unknown browsers, and all browsers on Windows and Linux.

**Rules first, AI as an option.** Tasks come from tested rules in `src/core`: same document, site or project words, with short
visits kept inside. The local AI can suggest better names while the Mac is plugged in and idle. It is off by default, its answer is checked,
and any failure keeps the name of the rule. Titles go to it as data, never as instructions.

**The user is right.** Order of names: the user, an earlier correction, AI, rule. Corrections stay on their sessions, so a new
analysis cannot undo them.

**Stored as it happens.** Every 2 seconds the running session gets its new end. A crash loses at most one step. Each session
keeps its own local day and time zone, so travel and midnight do not move old work.

**Recorded tasks are facts first.** `native/task-watcher` runs only during a recording. It says which element was clicked and that a
field got text, never which text. `core/steps.ts` turns that into steps, `core/sop-doc.ts` into an SOP, both without any model.
Opening a menu and choosing in it is one step (`core/menu.ts`). The helper keeps the window as it was at the last clicks in memory and compares them: what
appeared is the menu, and the control shows the value before and after. Names told by Accessibility are facts. Text read from the picture is marked "please check", and an
unclear choice gets no name. If the clicks do not fit together, they stay two plain steps.
Covering a part of a picture paints it over in the file; a blur could be worked back.

**No network.** The window may load only its own files: a strict content policy, and every other request is cancelled. The
main process talks to its own llama.cpp server on `127.0.0.1` (new port and key each time), and to huggingface.co when the user loads
the model. A test checks that no other address is in the code. The server ends with Binom, also after a crash.

**Small model, small job.** On ten made-up windows Qwen3.5 4B never named a wrong element, but in the app it once called a print button
"save button". So names from pictures are always a guess to check, and unnamed elements get no reason at all.

**Look.** System font, one accent colour, no decoration. Category colours are checked for colour blindness in light and dark,
and a written name always stands next to them.

## Known limits

- Work inside one app without a changing title looks like one task.
- The SOP draft under Repeated work knows apps and pages, not clicks. Record the task to get those.
- Task recording was tested on made-up pages inside the app's own test window. Other apps and a real Chrome still need a test with permissions on.
- Menus: `tests/menus` holds 35 made-up ones, `MENUS=all npx playwright test menus` runs them. Of the first 8 kept back, one got a wrong name (a ticked value taken for the name of the
  list). That was fixed, and 6 new unseen ones then got none. The pictures there come from the test window, not from the recorder itself.
- Recorded pictures show whatever the window shows. The review is the safeguard, not a filter.
- The Mac app is signed for the computer it was built on only. A build without the certificate loses its permissions with each new build: remove the entry with the minus
  button and add the app again.

## Understanding normal work

`Follower` uses the same helper, steps and privacy rules as a recorded task. `pieces.ts` cuts the stream: after 5 minutes without a step, after a final action such as
Save or Send, or when site and goal change. `Looker` asks the local AI one question at a time and stores each answer, so it can stop at any moment and go on later.

- The cuts are rules, not understanding. Work that jumps between two apps can become two tasks, or two tasks can become one.
- The AI sees at most 5 pictures of a task. Its goal is a guess from names and pictures, and is shown as "Probably for".
- `alike.ts` finds the same task again by its steps and element names, so a page that renames its buttons counts as a new task.

## Repeating an SOP

`Replayer` goes through the recorded facts of an approved SOP, not through its text, so an edited sentence never changes what is pressed. `native/hands.m` has two actions,
press and write, and no way to click at a point. It looks twice, 0.4 s apart, because a page that just changed can still tell its old names for a moment.

- Which buttons are risky is judged by their names in English, German and French. A button named "Go" that sends something is not recognised. The click on each step is the real safeguard.
- After a step, the result is checked only if another page came up when the task was recorded, or if a text was written.
- The local AI has no part in this. It neither chooses steps nor finds elements.
