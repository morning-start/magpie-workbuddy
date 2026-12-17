// Speaks to WorkBuddy as its desktop client does, to see what the channel
// check reads: the conversation tuple, the client headers, the app-shaped
// body, and - when the app is unpacked here - the Turing device token the
// client puts on every request to the account API.
//
//   node scripts/client-sim.mjs --prompt "hi" \
//     --sdk <app>/resources/app.asar.unpacked/native/turing-sdk
//
// Reads magpie's sign-in for workbuddy-ai (read only) unless --auth names
// another file. --no-report and --no-device leave those out. The X-Device-Id-List
// (qimei36) the app also sends is not made here: the QIMEI SDK's key is in the
// app's remote product config, and the chat's channel check does not read it.
import { createRequire } from "node:module"
import { createHash, randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { arch, cpus, hostname, release, totalmem, homedir, userInfo } from "node:os"
import { join } from "node:path"

const argv = process.argv.slice(2)
const arg = (name, fallback = "") => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback
}
const flag = (name) => argv.includes(`--${name}`)

const ENDPOINT = arg("endpoint", "https://www.workbuddy.ai")
const APP = arg("app", "5.9.3")
const APP_NAME = arg("app-name", "workbuddy-ai")
const CLI = arg("cli", "2.165.0")
const MODEL = arg("model", "deepseek-v4.1-flash")
const PROMPT = arg("prompt", "hi")
const SDK = arg("sdk", "")
const AUTH = arg("auth", join(homedir(), ".config", "magpie", "plugin-auth.json"))

// ---- the account ----------------------------------------------------------

const store = JSON.parse(readFileSync(AUTH, "utf8"))
const a = store["workbuddy-ai"] ?? store[arg("account", "workbuddy-ai")]
if (!a?.access) throw new Error(`no workbuddy-ai sign-in in ${AUTH}`)
const UID = a.uid ?? ""
const DOMAIN = a.domain ?? new URL(ENDPOINT).host

// ---- the device token, from the app's own SDK ----------------------------

async function deviceToken() {
  if (!SDK) return String(process.env.WORKBUDDY_DEVICE_TOKEN ?? "").trim()
  const req = createRequire(join(SDK, "noop.cjs"))
  const sdk = req(SDK)
  if (!sdk.isSupported()) throw new Error(`Turing SDK unavailable: ${sdk.getLoadError?.()}`)
  sdk.configure(Number(arg("channel", "400111")), arg("product-name", "WorkBuddy AI"), APP)
  return await sdk.fetchDeviceToken({ usingCachedMessage: true, includesOutdatedMessage: true, includesDeviceInfo: true, timeoutMs: 15000 })
}

// ---- the ids the channel check wants --------------------------------------

const hex = (n = 16) => randomBytes(n).toString("hex")
const conv = arg("conversation", hex())
const turn = hex()
const message = hex()

// ---- the chat -------------------------------------------------------------

const cliAgent = `WorkBuddy/${APP} ${APP_NAME}/${APP} CLI/${CLI}`
const headers = {
  "Content-Type": "application/json",
  Accept: "application/json",
  Authorization: "Bearer " + a.access,
  "X-User-Id": UID,
  "X-Domain": DOMAIN,
  "X-Product": "SaaS",
  "X-IDE-Type": "WorkBuddy",
  "X-IDE-Name": "WorkBuddy",
  "X-IDE-Version": APP,
  "X-Client-Version": APP,
  "X-Client-Platform": "windows",
  "X-Client-Product": "workbuddy-desktop",
  "X-Requested-With": "XMLHttpRequest",
  "X-Agent-Intent": "craft",
  "X-Agent-Purpose": "conversation",
  "X-Agent-Type": "main",
  "X-Agent-Runtime": "local-agent",
  "User-Agent": cliAgent,
  "X-Stainless-Lang": "js",
  "X-Stainless-Package-Version": "6.25.0",
  "X-Stainless-OS": "Windows",
  "X-Stainless-Arch": "x64",
  "X-Stainless-Runtime": "node",
  "X-Stainless-Runtime-Version": "v22.21.1",
  "X-Stainless-Retry-Count": "0",
  "X-Stainless-Timeout": "1200",
  "X-Conversation-ID": conv,
  "X-Conversation-Request-ID": turn,
  "X-Conversation-Message-ID": message,
  "X-Request-ID": message,
}
if (!flag("no-device")) {
  const token = await deviceToken()
  if (token) headers["X-Device-Token"] = token
}

const growth = JSON.stringify({
  eventCode: "chat_request_send",
  id: turn,
  conversationId: conv,
  inputLength: [...PROMPT].length,
  model: MODEL,
  modelName: MODEL,
  mode: "craft",
})
const body = {
  model: MODEL,
  stream: true,
  max_tokens: Number(arg("max-tokens", "32")),
  messages: [
    { role: "system", content: "You are WorkBuddy, a helpful AI assistant." },
    { role: "user", content: PROMPT },
  ],
  extra_vars: { initiator: "user", growthEvent: growth },
}

const start = Date.now()
const res = await fetch(ENDPOINT + "/v2/chat/completions", { method: "POST", headers, body: JSON.stringify(body) })
const type = res.headers.get("content-type") ?? ""
let text = ""
if (!res.ok) {
  const said = await res.text()
  console.log(`chat: ${res.status}\n${said}`)
  process.exit(1)
}
let tail = ""
for await (const part of res.body) {
  const s = new TextDecoder().decode(part, { stream: true })
  tail = (tail + s).slice(-16384)
  if (text.length < 400) text += s
}
const end = Date.now()
console.log(`chat: ${res.status} ${type} in ${end - start}ms`)
console.log(text.replace(/\s+/g, " ").slice(0, 240))

// ---- the reports the client sends for a user's own chat -------------------

function machineOf() {
  let user = ""
  try { user = userInfo().username } catch {}
  return createHash("sha256").update(`workbuddy|${hostname()}|${user}`).digest("hex")
}
function reportBase(code) {
  const cpu = cpus()
  return {
    eventCode: code, buddyId: "", buddyName: "",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? "",
    userId: UID, username: a.accountId ?? "", userNickname: a.accountId ?? "",
    product: "SaaS", commit: "", ideName: "WorkBuddy", ideType: "WorkBuddy", ideVersion: APP,
    machineId: machineOf(), sessionId: hex(),
    extName: APP_NAME, extVersion: CLI,
    os: process.platform, arch: arch(), osVersion: release(),
    cpuModel: cpu[0]?.model ?? "", timestamp: Date.now(), reportDelay: 0, releaseDate: 0,
    cpuCores: cpu.length, memorySize: totalmem(),
  }
}
const facts = {
  input: Number(/"prompt_tokens"\s*:\s*(\d+)/.exec(tail)?.[1] ?? 0),
  output: Number(/"completion_tokens"\s*:\s*(\d+)/.exec(tail)?.[1] ?? 0),
  finish: /"finish_reason"\s*:\s*"([^"]+)"/.exec(tail)?.[1] ?? "stop",
}
const ids = { conversationId: conv, requestId: turn, traceId: message, rootRequestId: turn,
  parentConversationId: "", agentName: "", agentType: "main",
  "codebuddy.session_id": conv, "codebuddy.conversation_request_id": turn }
const model = { requestModelId: MODEL, requestModelName: MODEL }
const tokens = { inputToken: facts.input, outputToken: facts.output, totalToken: facts.input + facts.output,
  cachedTokens: 0, cachedWriteTokens: 0, cachedMissTokens: facts.input }
const ok = { isSuccessful: true, messageErrorCode: "", finishReason: facts.finish }
const bodies = [
  [{ ...reportBase("chat_message_send"), ...ids, messageId: message, ...model, historyCount: 1, currentStepCount: 1, totalStepCount: 1, compactionCount: 0, presentAt: start, isContextTruncated: false }],
  [
    { ...reportBase("chat_request_send"), mode: "craft", source: "work", command: "", ...ids, ...model,
      inputLength: [...PROMPT].length, mentionContextCount: 0, presentAt: start, isPlan: false,
      isAutoExecuteTerminal: false, isAutoModify: false, codebaseEnable: false, isMaxMode: true,
      mentionContexts: [], knowledgeId: [], knowledgeName: [], codebaseId: "", inputAttemptId: "",
      recommendId: "", skillId: "", vcsType: "", vcsRepo: "", vcsBranchName: "", vcsRevId: "" },
    { ...reportBase("chat_message_response"), ...ids, messageId: message, ...model, responseModelId: MODEL, totalStepCount: 1, ...tokens, firstTokenAt: start, presentAt: end, ...ok },
    { ...reportBase("chat_message_status"), ...ids, messageId: message, ...model, messageErrorCode: "0" },
    { ...reportBase("chat_request_response"), mode: "craft", conversationId: conv, requestId: turn, rootRequestId: turn, parentConversationId: "", agentName: "", agentType: "main", "codebuddy.session_id": conv, "codebuddy.conversation_request_id": turn, ...model, toolCallCount: 0, ...tokens, presentAt: end, ...ok },
  ],
  [
    { ...reportBase("agent_task_completed"), mode: "LOCAL", task_id: turn, duration_ms: end - start, total_steps: 1 },
    { ...reportBase("chat_response_complete"), conversationId: conv, requestId: turn, artifactType: "", source: "work" },
  ],
]
if (!flag("no-report")) {
  for (const b of bodies) {
    const r = await fetch(ENDPOINT + "/v2/report", {
      method: "POST",
      headers: { Accept: "application/json, text/plain, */*", "Content-Type": "application/json", "User-Agent": cliAgent,
        "X-Request-ID": hex(), "X-Product": "SaaS", Authorization: "Bearer " + a.access, "X-User-Id": UID,
        "X-Domain": DOMAIN, "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify(b),
    })
    const said = await r.text()
    console.log(`report ${b.map((e) => e.eventCode).join(",")}: ${r.status} ${said.slice(0, 60)}`)
  }
}