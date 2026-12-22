# AGENTS.md

Rules for AI coding agents working in this repository. Read this before you change anything. Human docs:
[README.md](README.md), [CONTRIBUTING.md](CONTRIBUTING.md), [ARCHITECTURE.md](ARCHITECTURE.md), [docs/](docs/).
Keep this file short: add a rule only when a mistake has happened (or nearly happened) twice.

## Hard rules

- **Every feature works for every format.** Loaders fill the shared model; no format-specific branches in the viewport,
  panels or tools. Follow the checklist in [ARCHITECTURE.md](ARCHITECTURE.md).
- **PDF shows everything the file contains** (text, fills, annotations, images). Never drop content silently because of a
  limit; if something cannot be shown, tell the user.
- **No personal or client data in the repo**: no client/test models from the owner's work, no screenshots, no local paths
  (`C:\Users\…`, `/Users/…`), names, e-mails or keys. Fixtures are self-generated (`scripts/make-fixtures.mjs`) or public samples.
- **Modules stay outside.** Nothing module-specific (Sprinkler, Cloud, Stock) goes into this repo; only generic hooks
  in `src/extensions/`.
- **Breaking changes** (dropping a stored format, removing a feature, changing saved data) keep old data readable:
  migrate on read, never discard it.
- Public text (UI, README, commits, GitHub names) is English or bilingual EN/HU.

## Every push to `main`

1. Bump the version in `package.json` (SemVer: feature = minor, fix = patch, breaking = major) and add the
   `CHANGELOG.md` section for it. Each version bump publishes a desktop release, so `main` must always be releasable.
2. Commit as the owner: `Peter Kubis <64769591+niricaco@users.noreply.github.com>`. No `Co-Authored-By` or
   `Claude-Session` trailers.
3. Run the checks for what you changed (table below). Never skip, disable or loosen a test to get green.
4. **Security review before release** when a change touches sign-in, access rights, new API addresses, file import,
   secrets or packages: write "Security review needed" in the PR and wait for the review. Everything else goes out without it.

## Which checks to run

| Change | Run |
| --- | --- |
| Docs, comments, `CHANGELOG.md` only | nothing beyond reading the diff |
| Logic in `src/engine`, `src/utils`, loaders | `npm run lint` + `npm test` |
| UI, viewport, a loader's output | `npm run lint` + `npm test` + `npm run build` + the related e2e spec |
| Build, Electron, workflows, dependencies | everything: `lint`, `test`, `build`, `npm run test:e2e` |

The desktop release workflow runs `lint`, unit tests and the **full** e2e suite, and publishes nothing unless all pass.

## Every bug fix comes with a regression test

Write a test that fails without the fix and passes with it (unit test in `tests/unit/` where possible, e2e in
`tests/e2e/` when the bug is only visible in the browser). Name it after the behaviour, not the version.
A fix without such a test is not done, unless a test is truly impossible; then say why in the commit body.

## Known pitfalls

- e2e runs Chromium with SwiftShader (software WebGL): wait for the model to be drawn or the layout to settle,
  never use fixed sleeps; tolerate small pixel differences.
- The lockfile is made on Linux; desktop builds add Windows/macOS native bindings via `scripts/native-bindings.mjs`.
- The web app is served at the domain root (`VITE_BASE_PATH=/`); do not hard-code `/Kubiro/` paths.
