// Builds the small macOS helpers. Needs only Apple's Command Line Tools.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const build = (source, target, ...more) => execFileSync('clang', [
  '-fobjc-arc', '-O2', '-Wall', '-Wextra', '-Werror', '-Wno-deprecated-declarations', '-arch', 'arm64', '-arch', 'x86_64',
  '-mmacosx-version-min=12.0', '-framework', 'AppKit', '-framework', 'ApplicationServices', '-framework', 'Carbon', ...more, source, '-o', target,
], { stdio: 'inherit' })

if (process.platform === 'darwin') {
  mkdirSync('native/bin', { recursive: true })
  build('native/front-window.m', 'native/bin/front-window')
  build('native/task-watcher.m', 'native/bin/task-watcher', '-framework', 'ImageIO', '-framework', 'Vision', '-weak_framework', 'ScreenCaptureKit', '-Wno-unguarded-availability-new')
  build('native/hands.m', 'native/bin/hands')
  if (process.argv.includes('test')) build('native/test-addon.m', 'native/bin/test-addon.node', '-framework', 'Vision', '-framework', 'ImageIO', '-shared', '-undefined', 'dynamic_lookup')
}
