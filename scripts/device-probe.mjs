// Asks WorkBuddy's own product config for the two device signals its desktop
// client would mint with, and which the installer cannot supply:
//
//   config.turingSdk.channelId  the channel the Turing Shield SDK is bound to
//                               (configure(channelId, productName, version)),
//                               which is what X-Device-Token comes out of;
//   config.qimei36AppKey[os]    the QIMEI SDK key behind X-Device-Id-List's
//                               qimei36.
//
// Both arrive in /v3/config, not in app.asar, and the app skips minting while
// the config carries neither ("appKey missing", "not configured for this
// build"). This prints what a tenant sends today, so a rollout is visible
// without unpacking a build or waiting for the app to send something.
//
//   node scripts/device-probe.mjs                  # both builds
//   node scripts/device-probe.mjs --site workbuddy --json
//   node scripts/device-probe.mjs --auth <file> --account workbuddy#abc123
//
// Reads magpie's sign-ins (read only), default ~/.config/magpie/plugin-auth.json
// or MAGPIE_AUTH_FILE. A site whose sign-in is missing or expired is skipped.
// Exit code: 0 a device signal is served, 1 none is, 2 nothing could be asked.
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

// The builds the plugin knows, named as src/index.mjs names them. app and cli
// are the versions a request claims to be, the probe reading only what a
// current client would be served; --app and --cli override them.
export const SITES = {
  workbuddy: {
    id: "workbuddy",
    endpoint: "https://copilot.tencent.com",
    account: "workbuddy",
    app: "5.13.1",
    appName: "WorkBuddy",
    cli: "2.165.0",
  },
  "workbuddy-ai": {
    id: "workbuddy-ai",
    endpoint: "https://www.workbuddy.ai",
    account: "workbuddy-ai",
    app: "5.13.1",
    appName: "workbuddy-ai",
    cli: "2.165.0",
  },
}

// agentOf is the User-Agent both builds send: the platform at the app's
// version, the CLI's applicationName at the same one, then its own. The
// config route answers 400 12403 ("check ua, get coding copilot version
// error") to a request without a version in it.
export function agentOf(site, version = site.app) {
  return `WorkBuddy/${version} ${site.appName}/${version} CLI/${site.cli}`
}

// signalsOf reads a /v3/config answer (its data, or the whole body when a
// caller passes one) for the two fields. qimei36AppKey is per platform, and
// the app reads only its own: a win32 build on a darwin-only key mints
// nothing. turingFlag is productFeatures.TuringDeviceToken, the remote
// switch that stops the SDK even where a channel is served.
export function signalsOf(data, platform = process.platform) {
  const body = data?.data ?? data ?? {}
  const config = body.config ?? {}
  const rawKeys = config.qimei36AppKey
  const rawKey = typeof rawKeys === "string" ? rawKeys : rawKeys?.[platform]
  const turing = config.turingSdk ?? {}
  const channel = Number.isInteger(turing.channelId) && turing.channelId > 0 ? turing.channelId : null
  const flag = body.productFeatures?.TuringDeviceToken
  return {
    qimei36AppKey: typeof rawKey === "string" && rawKey.trim() ? rawKey.trim() : null,
    turingChannel: channel,
    turingTmf: typeof turing.tmfServerUrl === "string" ? turing.tmfServerUrl : null,
    turingFlag: typeof flag === "boolean" ? flag : undefined,
  }
}

// served is whether the tenant hands the app what it needs to mint either
// signal. A channel with the flag off is a channel the app will not use.
export function served(signals) {
  if (!signals) return false
  const turing = signals.turingChannel !== null && signals.turingFlag !== false
  return Boolean(signals.qimei36AppKey || turing)
}

export function exitCodeOf(asked) {
  const answered = asked.filter((r) => r.status === 200)
  if (!answered.length) return 2
  return answered.some((r) => served(r.signals)) ? 0 : 1
}

const argv = process.argv.slice(2)
const arg = (name, fallback = "") => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback
}
const flag = (name) => argv.includes(`--${name}`)

async function ask(site, store, { app, timeout }) {
  const account = store[arg("account", site.account)] ?? store[site.account]
  if (!account?.access) return { site: site.id, skipped: "no sign-in" }
  const headers = {
    Authorization: "Bearer " + account.access,
    "X-User-Id": account.uid ?? "",
    "X-Domain": account.domain ?? new URL(site.endpoint).host,
    Accept: "application/json, text/plain, */*",
    "User-Agent": agentOf(site, app || site.app),
  }
  const stop = AbortSignal.timeout(timeout)
  let res, text
  try {
    res = await fetch(site.endpoint + "/v3/config", { headers, signal: stop })
    text = await res.text()
  } catch (e) {
    return { site: site.id, error: e?.message ?? String(e) }
  }
  let body
  try {
    body = JSON.parse(text)
  } catch {
    return { site: site.id, status: res.status, error: `not JSON: ${text.slice(0, 80)}` }
  }
  if (res.status !== 200) {
    const hint = body?.code === 12403 ? " (the route wants a version in the UA)" : ""
    return { site: site.id, status: res.status, error: `${body?.code ?? ""} ${body?.msg ?? ""}${hint}`.trim() }
  }
  return { site: site.id, status: 200, signals: signalsOf(body) }
}

function line(r, platform) {
  if (r.skipped) return `${r.site.padEnd(14)} skipped: ${r.skipped}`
  if (r.error) return `${r.site.padEnd(14)} ${String(r.status ?? "-").padEnd(4)} ${r.error}`
  const s = r.signals
  const qimei = s.qimei36AppKey ? `set (${s.qimei36AppKey.length} chars)` : "-"
  const turing = s.turingChannel === null ? "-" : String(s.turingChannel)
  const flagText = s.turingFlag === undefined ? "absent" : String(s.turingFlag)
  const verdict = served(s) ? "served" : "not served"
  return `${r.site.padEnd(14)} 200  qimei36AppKey[${platform}]: ${qimei.padEnd(16)} turingSdk.channelId: ${turing.padEnd(8)} TuringDeviceToken: ${flagText.padEnd(7)} ${verdict}`
}

async function main() {
  const authFile = arg("auth", process.env.MAGPIE_AUTH_FILE || join(homedir(), ".config", "magpie", "plugin-auth.json"))
  const wanted = arg("site", "")
  const sites = wanted ? [SITES[wanted]].filter(Boolean) : ["workbuddy", "workbuddy-ai"].map((id) => SITES[id])
  if (!sites.length) throw new Error(`no such site: ${wanted} (workbuddy, workbuddy-ai)`)
  const store = JSON.parse(readFileSync(authFile, "utf8"))
  const timeout = Number(arg("timeout", "15000"))
  const app = arg("app", "")
  const asked = []
  for (const site of sites) asked.push(await ask(site, store, { app, timeout }))
  if (flag("json")) {
    process.stdout.write(JSON.stringify({ platform: process.platform, asked, reachable: asked.filter((r) => r.status === 200).length }, null, 2) + "\n")
  } else {
    if (!flag("quiet")) console.log(`device signals, platform ${process.platform}, from ${authFile}`)
    for (const r of asked) console.log(line(r, process.platform))
    const anyServed = asked.some((r) => r.status === 200 && served(r.signals))
    const reachable = asked.some((r) => r.status === 200)
    console.log(
      anyServed
        ? "verdict: a tenant serves a device signal - the app can mint it, and so can a client that unpacks its native SDK"
        : reachable
          ? "verdict: no device signal served - the app leaves X-Device-Token and X-Device-Id-List off, as this plugin does"
          : "verdict: nothing answered - check the sign-ins and the network",
    )
  }
  process.exitCode = exitCodeOf(asked)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e?.message ?? String(e))
    process.exitCode = 2
  })
}