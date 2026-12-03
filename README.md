# Baz's RNG + Ably

This package contains the server-side token endpoint for the standalone game. It is designed for a static frontend deployed alongside a Vercel-style Node/serverless function.

## Ably app status

The signed-in Ably app is **Game chat** (`App ID: uWIorQ`). TLS is required and the app is enabled. The app currently has a restricted **Subscribe only** key and a **Root** key. The Root key must remain server-side and must never be copied into the browser game.

The frontend uses the Chat room `bazs-rng-global`. Ably creates the room when the first client attaches; no dashboard-side room creation is needed.

## Deploy

1. Install dependencies with `npm install`.
2. Add the full Root API key as the hosting provider's `ABLY_API_KEY` secret. Do not commit it or place it in HTML.
3. Set `ALLOWED_ORIGIN` to the deployed game origin if the API and frontend are on different origins.
4. Deploy this folder as the project root. The endpoint will be available at `/api/ably-token`.
5. Serve `bazs_rng_island_redesign_cutscenes_ably.html` from the same deployment, or change `ABLY_TOKEN_ENDPOINT` in the HTML if the endpoint is hosted elsewhere.

The endpoint creates one-hour token requests scoped only to the public game chat room with publish, subscribe, presence, and history permissions. The example client ID is a stable anonymous browser ID, so this is suitable for a first playable chat but is not an account or anti-impersonation system.

## Moderator/admin security

The existing admin panel is intentionally still labeled local developer tools. Do not expose moderator controls through the public token endpoint. To make remote moderator channels secure, add real user authentication and issue a separate moderator-scoped token only after server-side role validation. The next safe channel would be `bazs-rng-moderator::$chat` with `publish`, `subscribe`, `presence`, and `history`, granted only to verified moderators.
