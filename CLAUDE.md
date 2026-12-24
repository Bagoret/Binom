# Worktrace

- `src/core`: pure logic with tests, no Electron. `src/main`: Electron, storage, recording. `src/renderer`: the window. `native`: macOS helper.
- Titles are read through Accessibility, not Screen Recording, because the app promises to take no pictures.
- If a browser cannot say whether a window is private, record only the app. Never loosen this.
- What the user corrects always wins over rules and AI.
- Tests and pictures use made-up data only (`WORKTRACE_EXAMPLE=1`). Never put real window titles into the repository.
- Run `npm run check` before each commit. Open points are in the README.
