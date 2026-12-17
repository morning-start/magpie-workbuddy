// What scripts/device-probe.mjs reads out of a /v3/config answer: the two
// device signals WorkBuddy's app mints with, neither of which the installer
// carries. Pure functions only - the probe's request is exercised by running
// it against a sign-in, not here.
import { test, expect } from "bun:test"
import { SITES, agentOf, signalsOf, served, exitCodeOf } from "../scripts/device-probe.mjs"

test("the UA carries a version, as the config route demands", () => {
  expect(agentOf(SITES.workbuddy)).toBe("WorkBuddy/5.13.1 WorkBuddy/5.13.1 CLI/2.165.0")
  expect(agentOf(SITES["workbuddy-ai"])).toBe("WorkBuddy/5.13.1 workbuddy-ai/5.13.1 CLI/2.165.0")
  expect(agentOf(SITES.workbuddy, "5.12.5")).toContain("WorkBuddy/5.12.5")
  // no "undefined" or empty segment, which the route answers 400 12403 to
  expect(agentOf(SITES.workbuddy)).not.toContain("undefined")
})

test("qimei36AppKey is read for this platform only", () => {
  const keyed = { config: { qimei36AppKey: { win32: "win-key", darwin: "mac-key" } } }
  expect(signalsOf(keyed, "win32").qimei36AppKey).toBe("win-key")
  expect(signalsOf(keyed, "darwin").qimei36AppKey).toBe("mac-key")
  expect(signalsOf(keyed, "linux").qimei36AppKey).toBeNull()
  // one string is every platform's, as a config may say it once
  expect(signalsOf({ config: { qimei36AppKey: "one-key" } }, "win32").qimei36AppKey).toBe("one-key")
  expect(signalsOf({ config: { qimei36AppKey: "   " } }, "win32").qimei36AppKey).toBeNull()
})

test("turingSdk is a channel id and a TMF address", () => {
  const s = signalsOf({ config: { turingSdk: { channelId: 400111, tmfServerUrl: "https://tmf.example" } } })
  expect(s.turingChannel).toBe(400111)
  expect(s.turingTmf).toBe("https://tmf.example")
  // a channel is a positive integer: anything else is not one
  expect(signalsOf({ config: { turingSdk: { channelId: "400111" } } }).turingChannel).toBeNull()
  expect(signalsOf({ config: { turingSdk: { channelId: 0 } } }).turingChannel).toBeNull()
  expect(signalsOf({}).turingChannel).toBeNull()
})

test("TuringDeviceToken is the remote switch over the SDK", () => {
  const on = signalsOf({ productFeatures: { TuringDeviceToken: true } })
  const off = signalsOf({ productFeatures: { TuringDeviceToken: false } })
  expect(on.turingFlag).toBe(true)
  expect(off.turingFlag).toBe(false)
  // absent is not false: the app only stops on an explicit false
  expect(signalsOf({}).turingFlag).toBeUndefined()
})

test("served: either signal is enough, a switched-off channel is not", () => {
  const none = signalsOf({ config: {} })
  expect(served(none)).toBe(false)
  expect(served(signalsOf({ config: { qimei36AppKey: { win32: "k" } } }))).toBe(true)
  expect(served(signalsOf({ config: { turingSdk: { channelId: 400111 } } }))).toBe(true)
  // the remote flag off means the app will not use the channel it was served
  expect(
    served(
      signalsOf({ config: { turingSdk: { channelId: 400111 } }, productFeatures: { TuringDeviceToken: false } }),
    ),
  ).toBe(false)
})

test("the exit code says whether anything is served", () => {
  const answered = (signals) => ({ site: "workbuddy", status: 200, signals })
  const none = signalsOf({ config: {} })
  const withKey = signalsOf({ config: { qimei36AppKey: { win32: "k" } } })
  expect(exitCodeOf([answered(none)])).toBe(1)
  expect(exitCodeOf([answered(none), answered(withKey)])).toBe(0)
  // nothing reachable is a different answer from "nothing served"
  expect(exitCodeOf([{ site: "workbuddy", error: "expired" }])).toBe(2)
  expect(exitCodeOf([{ site: "workbuddy", skipped: "no sign-in" }])).toBe(2)
  // a skipped site does not hide a served one
  expect(exitCodeOf([{ site: "workbuddy", skipped: "no sign-in" }, answered(withKey)])).toBe(0)
})