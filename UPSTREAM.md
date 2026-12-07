// How the @magpie-community/opencode-workbuddy-auth copy was reproduced in
// this repository.
//
//   upstream : magpie-community/plugins
//              https://github.com/magpie-community/plugins
//              packages/workbuddy
//   commit   : b9792be6201d73022b6aa93d8a5c230f4ac936a4
//              (2026-12-07 12:02:23 +0800)
//   version  : @magpie-community/opencode-workbuddy-auth 0.2.58
//   files    : 56 files, 941316 bytes
//
// Every file at the top level of this directory and everything under
// testdata/ is a byte-for-byte copy of the upstream package. Nothing was
// edited, renamed or reorganised. To re-check that:
//
//   git clone --depth 1 --filter=blob:none --sparse \
//     https://github.com/magpie-community/plugins.git /tmp/plugins
//   git -C /tmp/plugins sparse-checkout set packages/workbuddy
//   diff -r /tmp/plugins/packages/workbuddy <this directory>   # only .git/new files differ
//
// The upstream commit is date-pinned, so re-check the diff against that commit
// rather than against `main` if a later upstream commit has landed:
//
//   git -C /tmp/plugins checkout b9792be6201d73022b6aa93d8a5c230f4ac936a4
//
// Tests, as upstream runs them in CI (HOME must be a throwaway directory —
// usage.test.mjs refuses to run against a real home):
//
//   git clone --depth 1 --filter=blob:none --sparse \
//     https://github.com/magpie-community/plugins.git /tmp/plugins
//   # or, from this repository, with a temporary HOME:
//   HOME=$(mktemp -d) bun test
//
// Result for this copy: 496 pass, 0 fail, 10113 expect() calls across
// 45 test files (bun 1.4.5).