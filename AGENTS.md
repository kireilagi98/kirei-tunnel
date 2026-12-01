# Repository Guidelines

## Required Handover Workflow

Read this file and the complete [handover.md](handover.md) before every task in this repository. Use [README.md](README.md) for operating commands.

Update the handover's **Terakhir diakses** at the start of each task/session. Before the final response, update affected sections, **Terakhir diperbarui**, and append an access/change-log entry. This is required even for application read-only sessions: record their purpose and that no application change occurred.

Record what changed, why, affected files/configuration, actual verification, remaining limitations, and next steps. Distinguish historical results, local tests, deployment, network tests, and user confirmation. Never claim a check was rerun when it was not. Keep secrets out of documentation.

## Project Structure & Module Organization

This is a Node.js web proxy backed by Cloudflare Workers. `src/` contains the local proxy, shared destination policy, and Worker relay. `scripts/tunnel.ps1` manages the client/browser. `tests/*.test.mjs` use Node's built-in runner. Private runtime state and browser profiles live in ignored `.local/`; `.env` contains private client configuration.

## Build, Test, and Development Commands

Run from the root: `npm.cmd ci`, `npm.cmd run lint`, and `npm.cmd test`. Lint currently checks JavaScript syntax; 16 tests were last verified. There is no coverage threshold. Use `.local/npm-cache` when sandbox permissions require a workspace cache.

Use `.\scripts\tunnel.ps1` to start/open the browser and `-Stop` to stop the recorded client. Follow the handover's deployment procedure: shared policy changes require both Worker deployment and client restart. Documentation-only work needs neither. Set `WRANGLER_LOG_PATH` under `.local/` before invoking Wrangler.

## Coding Style & Naming Conventions

Use ES modules (`.mjs`), two-space indentation, UTF-8, and `.editorconfig`. Keep modules focused and documentation names lowercase with hyphens. Add behavioral tests for protocol, authentication, header handling, and fallback changes.

## Configuration & User Decisions

Preserve `.env`, Worker secrets, and the existing browser profile/login. Support general public web browsing on ports 80/443; retain private-address validation. The user rejected Psiphon and reported Symantec blocking WARP; routine maintenance should use the existing Node.js/Workers implementation. Do not disable TLS verification or alter Windows proxy/VPN settings as an incidental change.

## Commit & Pull Request Guidelines

Git publication was explicitly requested for kireilagi98/kirei-tunnel. Use focused imperative commit subjects and report actual validation. Do not change global Git identity or Windows credential storage; authentication for personal pushes must remain isolated from company credentials. Preserve private historical documentation under ignored .local/private-docs; do not restore its machine/account details into public docs.
