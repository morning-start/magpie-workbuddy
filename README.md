# WorkBuddy

A [magpie](https://usemagpie.ai) provider plugin for **WorkBuddy**.

## What it signs in to

WorkBuddy 订阅供应商：API key 登录，实时模型列表与额度展示。出现在 magpie 供应商页。

## How to sign in

An API key, saved as `{ type: "api", key }` in magpie's `plugin-auth.json`
(mode 600). The key never leaves this computer except in the requests it signs.

## Models

`workbuddy/…`, listed from the vendor's own `/models` when the account can be
asked, and from the package's default list until then.

## Use

```sh
magpie plugin add ./workbuddy   # a folder is loaded where it is
magpie plugin login workbuddy
magpie provider test workbuddy
magpie quota
```

In the app: **Plugins → Add a plugin**, give it the folder, then sign in on the
provider's row.

## Develop

```sh
bun test                              # the hooks, with fetch faked
bun ../../scripts/check.mjs workbuddy # load it the way magpie does
```

The whole thing runs in magpie's Bun plugin host. `auth.usage`, `auth.refresh`
and `auth.checkin` are magpie's own hooks; OpenCode ignores them, so this
package works there too.

## License

MIT
