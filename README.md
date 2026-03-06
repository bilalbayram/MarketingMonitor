# Marketing Monitor

Native desktop GUI for [metacli](https://github.com/nicknisi/metacli) -- a local Facebook Ad Manager experience powered by Electrobun.

## Features

- **Account-centric UX** -- Select an ad account from the sidebar; all panels (Campaigns, Ad Sets, Ads, Creatives, Audiences, Insights) operate in that account's context
- **18 specialized panels** -- Full feature parity with the metacli CLI covering campaigns, ad sets, ads, creatives, audiences, catalogs, Instagram, insights, auth, API, ops, smoke testing, enterprise governance, diagnostics, plugins, schema, changelog, and linting
- **Instagram feed** -- View all connected accounts' posts at a glance
- **Local SQLite database** -- Command history, result caching, saved queries
- **OS-native theming** -- Automatically follows system dark/light mode
- **Export** -- CSV and JSON export for insights and query results

## Prerequisites

- [Bun](https://bun.sh/) runtime
- [Electrobun](https://github.com/nicknisi/electrobun) v1.14.4+
- `meta` CLI binary (metacli) compiled and on PATH (or configured in Settings)

## Getting Started

```
bun install
bun run dev        # watch mode
# or
bun run start      # single run
```

## Architecture

```
[Webview] --RPC--> [Bun Process] --Bun.spawn()--> [meta ...commandPath --output json]
```

- **Bun process** (`src/bun/`) -- RPC handlers, metacli executor, SQLite DB, settings
- **Webview** (`src/mainview/`) -- Vanilla TypeScript with imperative DOM, no framework
- **Shared** (`src/shared/`) -- Types, route registry (~80 command routes across 18 nav groups)

## Project Structure

```
src/
  shared/
    types.ts          -- CommandRequest, CommandResult, envelope types, route types
    commands.ts       -- Route registry, field schemas, nav tree
  bun/
    index.ts          -- Main process: window, menu, tray, RPC handlers
    metacli.ts        -- CLI executor: spawn, parse, stream, cancel
    db.ts             -- SQLite: history, cache, saved queries, settings
  mainview/
    index.html        -- App shell
    index.css         -- Design system (dark/light themes)
    index.ts          -- Frontend entry: RPC, router, panel mounting
    state/
      account-context.ts -- Global account selection state
    components/       -- Sidebar, command form, result panel, data table, etc.
    panels/           -- 18 specialized panel renderers
```

## License

Private
