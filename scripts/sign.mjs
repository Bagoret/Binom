// Signs the Mac app with a self-made certificate of this computer. macOS then sees every build as the same app and
// keeps its permissions. An ad hoc signature changes with each build, so macOS forgets them: BINOM_SIGN=adhoc
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

export const CERTIFICATE = 'Binom Local Signing'
const run = (...args) => execFileSync(args[0], args.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** The SHA-1 of the certificate. Two with one name would be a mistake that nobody notices. */
function identity() {
  if (process.env.BINOM_SIGN === 'adhoc') return '-'
  const found = [...run('security', 'find-identity', '-p', 'codesigning').matchAll(/\b([0-9A-F]{40}) "(.+?)"/g)]
    .filter(([, , name]) => name === CERTIFICATE).map(([, hash]) => hash)
  const all = new Set(found)
  if (all.size !== 1) {
    throw new Error(`${all.size === 0 ? 'There is no' : 'There is more than one'} certificate "${CERTIFICATE}" in the keychain. ` +
      'See "Signing" in the README, or build with BINOM_SIGN=adhoc.')
  }
  return found[0]
}

export function sign(app) {
  const who = identity()
  const code = (path, ...more) => run('codesign', '--force', '--sign', who, '--timestamp=none', ...more, path)
  const resources = join(app, 'Contents/Resources')
  for (const name of ['front-window', 'task-watcher']) code(join(resources, name), '--identifier', `app.binom.desktop.${name}`)
  const llama = join(resources, 'llama')
  for (const name of readdirSync(llama).filter((one) => /\.dylib$|^llama-server$/.test(one))) code(join(llama, name))
  const frameworks = join(app, 'Contents/Frameworks')
  for (const name of readdirSync(frameworks)) code(join(frameworks, name), '--deep')
  code(app)
  run('codesign', '--verify', '--deep', '--strict', app)
  console.log(`  • signed          ${who === '-' ? 'ad hoc: macOS forgets permissions with each new build' : `with "${CERTIFICATE}"`}`)
}

export default function afterPack({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName === 'darwin') sign(join(appOutDir, `${packager.appInfo.productFilename}.app`))
}
