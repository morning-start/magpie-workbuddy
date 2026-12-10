// How this repository relates to the community package it maintains.
//
// origin
//   upstream : magpie-community/plugins
//              https://github.com/magpie-community/plugins
//              packages/workbuddy
//   commit   : b9792be6201d73022b6aa93d8a5c230f4ac936a4
//              (2026-12-07 12:02:23 +0800)
//   version  : @magpie-community/opencode-workbuddy-auth 0.2.58
//   scope    : packages/workbuddy, 56 files, 941316 bytes
//
// what is still byte-for-byte upstream
//   index.mjs, opencode.mjs, opencode2.mjs, REFUSED.md, every *.test.mjs and
//   everything under testdata/. The plugin's behaviour is upstream's; this
//   repository does not patch it.
//
// what this repository changed, and why
//   package.json   name -> @morning-start/opencode-workbuddy-auth (published
//                  from here, not under the community scope); repository ->
//                  this repository, which npm provenance and the publish
//                  workflow both check; keywords gained "magpie", "auth" and
//                  "provider" so magpie's Plugins search finds it; files now
//                  lists what ships (LICENSE, REFUSED.md included); scripts
//                  gained "test"; magpie.name and magpie.summary give the
//                  card its name and its en/zh line.
//   registry.json  new: the entry magpie's Plugins page reads
//                  (version 1, one provider entry, providers workbuddy and
//                  workbuddy-ai, summary in en and zh).
//   README.md      the standard sections were added around upstream's text:
//                  the title, "What it signs in to", "Use", "Develop" and
//                  "License". Upstream's "Signing in" became "How to sign in".
//                  Every other section is upstream's, unchanged.
//   LICENSE        new: MIT, as package.json already declared, credited to the
//                  community package's authors.
//   .gitignore     new: build, secret, log and sandbox state kept out of git.
//   .gitattributes new: LF in the repository whatever the checkout OS.
//   .github/workflows/publish.yml
//                  new: a v<version> tag publishes to npm with provenance.
//
// re-checking the diff against upstream
//
//   git clone --depth 1 --filter=blob:none --sparse \
//     https://github.com/magpie-community/plugins.git /tmp/plugins
//   git -C /tmp/plugins sparse-checkout set packages/workbuddy
//   git -C /tmp/plugins checkout b9792be6201d73022b6aa93d8a5c230f4ac936a4
//   diff -r /tmp/plugins/packages/workbuddy <this directory>
//
// The upstream commit is date-pinned, so diff against that commit rather than
// against `main`. Only the files listed above and the .git/ directory of this
// repository should differ.
//
// tests, as upstream runs them in CI
//
// Bun reads HOME once, at start, and usage.test.mjs refuses to run against a
// real home, so the suite needs a throwaway one:
//
//   HOME=$(mktemp -d) bun test
//
// On Windows set HOME and USERPROFILE to a temporary directory before bun:
//
//   $h = Join-Path $env:TEMP "wb-home"; New-Item -ItemType Directory -Force $h
//   $env:HOME = $h; $env:USERPROFILE = $h; bun test
//
// Result for this copy: 496 pass, 0 fail, 10113 expect() calls across 45 test
// files (bun 1.4.5), and unchanged after the packaging changes above.
