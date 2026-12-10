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
// layout, this repository
//   index.mjs         -> src/index.mjs          the plugin, moved not edited
//   REFUSED.md        -> docs/REFUSED.md        two prose paths updated
//   UPSTREAM.md       -> docs/UPSTREAM.md       this file, rewritten
//   <name>.test.mjs   -> tests/<name>.test.mjs  one import path each
//   testdata/         -> tests/testdata/        moved not edited
//   opencode.mjs      stays at the root         one import path: ./src/index.mjs
//   opencode2.mjs     stays at the root         upstream's, unchanged
//
// The root keeps only what magpie and OpenCode load: `main` is
// ./opencode.mjs (the 1.x face), `exports["."]` is ./opencode2.mjs (the 2.x
// face), and both lead into src/index.mjs. OpenCode 1.x refuses a package
// whose exports hold anything but plugins, which is why the 1.x face is a
// separate file that re-exports the two plugins and nothing else.
//
// what is still byte-for-byte upstream
//   opencode2.mjs, tests/testdata/*, every upstream test file's body apart
//   from its one import line, and docs/REFUSED.md apart from the two
//   `../index.mjs` paths above.
//
// what this repository changed, and why
//   src/index.mjs  one patch: when a refresh token ends. A time written as a
//                  duration × 1000, or in seconds, used to be stored and read
//                  as ms, so a sign-in whose file said 1970 was never renewed
//                  (refreshable() said ended, and the 401 retry path said so
//                  too). epochMs() reads such a value with its unit or
//                  refuses it, refreshEndOf() lets the token's own claims
//                  settle what the file got wrong, and the import path uses
//                  both (refreshEndIn). tests/expires.test.mjs holds it.
//   package.json   name -> @morning-start/magpie-workbuddy (published from
//                  here, not under the community scope; the data directory
//                  keeps its upstream name, see README); repository ->
//                  this repository, which npm provenance and the publish
//                  workflow both check; keywords gained "magpie" and
//                  "magpie-plugin" (with "opencode" and "auth"/"provider",
//                  which magpie's Plugins search asks npm for); files now
//                  lists what ships (opencode.mjs, opencode2.mjs, src, docs/
//                  REFUSED.md, LICENSE) and nothing else; scripts gained
//                  "test"; magpie.name, magpie.icon and magpie.summary give
//                  the card its name, icon and en/zh line.
//   registry.json  new: the entry magpie's Plugins page reads (version 1, one
//                  provider entry, providers workbuddy and workbuddy-ai,
//                  summary in en and zh).
//   README.md      the standard sections were added around upstream's text:
//                  title, "What it signs in to", "Use", "Develop", "License",
//                  plus the layout table. Upstream's "Signing in" became "How
//                  to sign in". Every other section is upstream's, unchanged.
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
//
//   up=/tmp/plugins/packages/workbuddy
//   diff -u $up/index.mjs src/index.mjs            # only the expiry patch
//   diff -u $up/opencode2.mjs opencode2.mjs        # no output: identical
//   diff -u $up/REFUSED.md docs/REFUSED.md         # only the two ../src paths
//   diff -r $up/testdata tests/testdata            # no output: identical
//   for f in tests/*.test.mjs; do diff -u $up/$(basename $f) $f; done
//                                                  # only the ../src/index.mjs line
//
// The upstream commit is date-pinned, so diff against that commit rather than
// against `main`.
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
// Result for this copy: 507 pass, 0 fail, once the 11 tests of this repository's
// own tests/expires.test.mjs are counted in: 46 files (bun 1.4.5). Unchanged
// above.