# Global Luck Admin Setup

The global-luck control is separate from the existing local developer multiplier. It sends an authenticated request to `/api/global-luck`; the Vercel function validates the admin key and publishes to the dedicated `bazs-rng-global-luck` Ably channel. Regular game tokens can subscribe to this channel but cannot publish to it. The Root Ably key remains server-side.

## One-time Vercel configuration

1. In the Vercel project settings, add `GLOBAL_LUCK_ADMIN_KEY` as a secret environment variable for the deployments where you want the feature enabled (Production and, if desired, Preview).
2. Generate a high-entropy value with a password manager or `openssl rand -hex 32`. Do not commit it, put it in `VITE_*`, or send it in chat.
3. Keep the existing server-side `ABLY_API_KEY` configured. Redeploy after adding or changing environment variables.
4. Open the game, enter `/simple` in chat to open the developer panel, and paste the key into the password field only when applying or resetting a global boost. Successful requests clear the field; the key is not saved in localStorage.

## Use and behavior

Choose a whole-number multiplier from 1 to 10,000 and a duration from 1 to 60 minutes, then choose **Grant Luck to Online Players**. Connected clients receive the boost immediately, display it in the luck HUD, and apply it to rolls until expiration. **Reset Global Luck** sends a server-published reset event. The boost is temporary and is never written to a player's local save.

Clients also attempt to read the latest event from Ably channel history at connection time. Whether a late-joining player can recover a still-active event depends on the Ably app's message-history retention/configuration; no separate durable global-state store is configured. If Ably history is unavailable, current connected clients still receive live broadcasts, while late joiners remain at ×1 until the next broadcast. Making this durable across arbitrary late joins would require a persistent state store.

The browser-side rolls and inventory remain client-simulated. Server-side authorization protects the shared broadcast and Ably key, but it does not make a modified client’s individual RNG outcome or inventory tamper-proof.
