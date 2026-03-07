# Marketing Monitor

Native desktop GUI for [metacli](https://github.com/bilalbayram/metacli), built with [Electrobun](https://github.com/blackboardsh/electrobun).

## Status

- macOS release target only for now
- `metacli` is required for the app to do anything useful
- the app can install or update `metacli` for the user and then sync schema packs automatically
- if you are doing it manually, run:

```bash
go install github.com/bilalbayram/metacli/cmd/meta@latest
meta schema sync
```

## Features

- Account-centric UX for campaigns, ad sets, ads, creatives, audiences, insights, Instagram, auth, diagnostics, and more
- Local SQLite storage for command history, result caching, and saved queries
- Native setup flow for installing or updating `metacli`
- Automatic detection of Go-installed `meta` binaries, even when GUI app `PATH` differs from terminal `PATH`
- Electrobun-based macOS packaging with GitHub Releases publishing

## Prerequisites

For local development:

- [Bun](https://bun.sh/)
- [Electrobun](https://github.com/blackboardsh/electrobun) via project dependencies
- [Go](https://go.dev/dl/) if you want the app to install or update `metacli` for you

For app users:

- macOS
- Go installed if they plan to use the built-in `metacli` installer

If `meta` is already installed somewhere custom, point Marketing Monitor at it in Settings.

## Getting Started

```bash
bun install
bun run dev
```

On first launch, Marketing Monitor will stop at setup until `metacli` is available. You can:

1. Click `Install / Update metacli` inside the app, or
2. Run `go install github.com/bilalbayram/metacli/cmd/meta@latest` and `meta schema sync` yourself, then hit `Recheck`, or
3. Open Settings and set an explicit path to an existing `meta` binary

## Release Workflow

Versioning is now driven from `package.json`. `electrobun.config.ts` reads that version directly, so there is only one version to bump.

To cut a release:

1. Update the version in `package.json`.
2. Merge or push that change to `main`.
3. GitHub Actions runs `.github/workflows/release.yml`.
4. The workflow builds the stable macOS Electrobun artifacts and publishes a GitHub Release tagged `v<version>`.

Current release assets come from `artifacts/` and include:

- macOS `.dmg`
- compressed `.app.tar.zst`
- Electrobun `update.json`

Stable GitHub releases must be signed and notarized or macOS Gatekeeper will flag the downloaded app as damaged. The release workflow expects these GitHub Actions secrets:

- `MACOS_CERTIFICATE` or `ELECTROBUN_CERT_P12_BASE64`
- `MACOS_CERTIFICATE_PWD` or `ELECTROBUN_CERT_P12_PASSWORD`
- `ELECTROBUN_DEVELOPER_ID`
- `ELECTROBUN_APPLEID`
- `ELECTROBUN_APPLEIDPASS`
- `ELECTROBUN_TEAMID`

The workflow accepts either the clearer `audio-tts`-style names (`MACOS_CERTIFICATE`, `MACOS_CERTIFICATE_PWD`) or the original Electrobun-specific names. The certificate secret must be the base64-encoded Developer ID Application `.p12` export, and the password secret must be the export password for that `.p12`.

For a local preflight before pushing:

```bash
bun run typecheck
bun run build:release
```

## Architecture

```text
[Webview] --RPC--> [Bun Process] --Bun.spawn()--> [meta ...commandPath --output json]
```

- `src/bun`: RPC handlers, metacli execution, metacli install/update flow, SQLite, settings
- `src/mainview`: vanilla TypeScript UI, setup flow, command panels
- `src/shared`: route registry and shared types

## License

MIT. See `LICENSE`.
