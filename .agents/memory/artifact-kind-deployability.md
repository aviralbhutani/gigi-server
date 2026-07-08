---
name: Artifact kind determines deployability
description: Only certain artifact kinds (web, mobile, data-app) can be published; api-kind artifacts cannot be deployed standalone, and kind cannot be changed after creation.
---

If a Publish attempt fails with something like "nothing to deploy — only design mockups and reusable libraries", check the `kind` field in each artifact's `.replit-artifact/artifact.toml`. An `api`-kind artifact alone is not deployable.

`verifyAndReplaceArtifactToml` hard-errors ("cannot change artifact kind") if you try to flip `kind` on an existing artifact — it must be created with the right kind from the start.

**Why:** the Publish flow's deployable-kind whitelist doesn't include `api`; a repo with only an API-kind artifact has nothing publishable even though the server itself is fully functional.

**How to apply:** when a project only has an `api` artifact, create an additional lightweight `web` (or `data-app`/`mobile`) artifact — e.g. a small landing page — that becomes the deployable entry point at `/`. Move any UI that previously lived at bare `/` on the api-server to a sub-path (e.g. `/dashboard`) so the two artifacts' proxy paths don't collide. Double-check any `services.production.health.startup` path in the api artifact's `artifact.toml` actually matches a mounted Express route (in this case `/api/healthz` needed an explicit `app.use("/api", healthRouter)` since the health route was originally only mounted at bare `/healthz`).
