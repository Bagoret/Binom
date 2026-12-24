// Builds the small macOS helper. Needs only Apple's Command Line Tools.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

if (process.platform === 'darwin') {
  mkdirSync('native/bin', { recursive: true })
  execFileSync('clang', [
    '-fobjc-arc', '-O2', '-Wall', '-Wextra', '-Werror', '-arch', 'arm64', '-arch', 'x86_64',
    '-mmacosx-version-min=12.0', '-framework', 'AppKit', '-framework', 'ApplicationServices',
    'native/front-window.m', '-o', 'native/bin/front-window',
  ], { stdio: 'inherit' })
}
