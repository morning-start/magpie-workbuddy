// What a release depends on, in one place, runnable before the tag rather
// than discovered in CI:
//
//   npm run check                     # the tarball and registry.json
//   npm run check:release -- --tag=v0.3.1
//                                     # plus "the manifest names this
//                                     # repository" and "the tag is the
//                                     # version"
//
// The workflows run this same file, so a failure here is the failure there.
// Nothing is written: the tarball is asked for with --dry-run, where the
// workflow used to leave a pack.json behind.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"

const fail = (why) => {
  console.error(why)
  process.exit(1)
}

const args = process.argv.slice(2)
const release = args.includes("--release")
const tagArg = args.find((a) => a.startsWith("--tag="))?.slice("--tag=".length)

const WANT = ["LICENSE", "README.md", "docs/REFUSED.md", "opencode.mjs", "opencode2.mjs", "package.json", "src/index.mjs"]

let packed
try {
  packed = execSync("npm pack --dry-run --json", { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
} catch (e) {
  fail(`npm pack --dry-run failed: ${(e.stderr || e.message || "").toString().trim()}`)
}

// ---- the tarball holds only what loads ------------------------------------
let entry
try {
  const raw = JSON.parse(packed)
  entry = Array.isArray(raw) ? raw[0] : Object.values(raw)[0]
} catch (e) {
  fail(`npm pack --dry-run printed no JSON: ${e.message}`)
}

const shipped = entry.files.map((file) => file.path).sort()
if (JSON.stringify(shipped) !== JSON.stringify(WANT)) {
  console.error("shipped:", shipped)
  console.error("want:   ", WANT)
  fail("the tarball holds something else than what loads")
}
console.log(`tarball: ${shipped.length} files, as it should be`)

// ---- registry.json is one magpie reads ------------------------------------
const pkg = JSON.parse(readFileSync("package.json", "utf8"))
const registry = JSON.parse(readFileSync("registry.json", "utf8"))

if (registry.version !== 1) fail("registry.json version is not 1")
if (!Array.isArray(registry.plugins) || registry.plugins.length !== 1) fail("registry.json plugins is not one entry")
const plugin = registry.plugins[0]
if (plugin.package !== pkg.name) fail(`registry.json lists ${plugin.package}, package.json is ${pkg.name}`)
if (!Array.isArray(plugin.providers) || !plugin.providers.length) fail("the entry names no providers")
if ("kind" in plugin) fail("a provider entry carries no kind")
if (!plugin.summary || !plugin.summary.en || !plugin.summary.zh) fail("the entry needs summary.en and summary.zh")
console.log(`registry.json: ${plugin.package}, ${plugin.providers.join(", ")}`)

// ---- the release itself ---------------------------------------------------
if (!release) process.exit(0)

const strip = (url) => String(url ?? "").trim().replace(/^git\+/, "").replace(/\.git$/, "").toLowerCase()

let want = process.env.GITHUB_REPOSITORY
  ? `${process.env.GITHUB_SERVER_URL || "https://github.com"}/${process.env.GITHUB_REPOSITORY}`
  : ""
if (!want) {
  try {
    want = execSync("git config --get remote.origin.url", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
  } catch {}
}
const have = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url

if (!want) {
  console.log("repository: skipped, no origin remote to compare with")
} else if (strip(have) !== strip(want)) {
  fail(
    `package.json repository is ${have || "<missing>"}; expected ${want}\n` +
      "set repository.url to this repository before publishing: npm provenance records where the package came from",
  )
} else {
  console.log(`repository: ${strip(have)}`)
}

const tag = (tagArg || process.env.GITHUB_REF_NAME || "").replace(/^v/, "")
if (!tag) {
  console.log("tag: skipped, --tag= or GITHUB_REF_NAME names none")
} else if (pkg.version !== tag) {
  fail(`tag v${tag} does not match package.json ${pkg.version}\n` + "bump the version, commit it, and tag that commit")
} else {
  console.log(`tag: v${tag} is package.json's version`)
}
