# Marketing Monitor

A desktop app for managing Meta ad accounts — with a built-in AI assistant that can analyze performance and take actions on your behalf.

<p align="center">
  <img src=".github/screenshot.png" alt="Marketing Monitor — Insights dashboard with AI chat" width="820" />
</p>

## What it does

Marketing Monitor gives you a single window into your Meta (Facebook & Instagram) advertising. Instead of juggling Business Manager tabs, you get a native app with fast local data, visual dashboards, and an AI that actually understands your ad account.

**AI Assistant** — Ask questions about your campaigns in plain English. The assistant reads your account data, spots trends, and can execute changes (like adjusting budgets) with your approval. Connect via OpenAI Codex OAuth login or bring your own OpenAI-compatible API key.

**Insights Dashboard** — KPI cards, multi-metric charts, and a per-ad performance table. Pick a preset period or custom date range. Export to CSV.

**Campaign Explorer** — Browse your campaigns, ad sets, and ads. View structure, status, and performance at every level.

## Install

Download the latest `.dmg` from [GitHub Releases](../../releases) and drag to Applications.

On first launch, the app will set up everything it needs automatically — no terminal required.

## Development

Built with [Electrobun](https://github.com/blackboardsh/electrobun) (Bun backend + native webview). The CLI engine is [metacli](https://github.com/bilalbayram/metacli).

```bash
bun install
bun run dev
```
