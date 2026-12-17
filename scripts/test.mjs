// Runs the suite under a throwaway home.
//
// tests/usage.test.mjs refuses to read a real sign-in, and Bun reads HOME
// once, at start: the isolation has to sit in the environment of the process
// that runs the tests, not inside a test. Doing it here means `npm test`
// works on a fresh clone, on every OS, with nothing to set by hand - where
// it used to need `HOME=$(mktemp -d) bun test` on Linux and both HOME and
// USERPROFILE on Windows, or it failed with a guard error.
//
//   npm test                      # the whole suite
//   npm test tests/usage.test.mjs # arguments go through to bun test
//   npm run test:watch            # the same, re-running on change
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const home = mkdtempSync(join(tmpdir(), "workbuddy-home-"))
// USERPROFILE is what homedir() reads on Windows, HOME what it reads
// elsewhere; both are set either way, so one script serves every runner.
const env = { ...process.env, HOME: home, USERPROFILE: home }

const cleanup = () => {
  try {
    rmSync(home, { recursive: true, force: true })
  } catch {}
}
process.on("exit", cleanup)
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(130))

const child = spawn(process.env.BUN || "bun", ["test", ...process.argv.slice(2)], {
  stdio: "inherit",
  env,
  windowsHide: true,
})

child.on("error", (e) => {
  cleanup()
  console.error(
    e?.code === "ENOENT"
      ? "bun is not on PATH: install it from https://bun.sh, or set BUN to its path"
      : `could not run bun: ${e.message}`,
  )
  process.exit(127)
})
child.on("close", (code, signal) => {
  cleanup()
  if (signal) process.exit(130)
  process.exit(code ?? 1)
})
