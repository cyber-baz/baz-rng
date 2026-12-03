const Ably = require('ably');

const ROOM = 'bazs-rng-global';
const CAPABILITY = JSON.stringify({
  [`${ROOM}::$chat`]: ['publish', 'subscribe', 'presence', 'history'],
  'bazs-rng-players': ['publish', 'subscribe', 'presence'],
  'bazs-rng-global-luck': ['subscribe', 'history'],
});

function corsHeaders(origin) {
  const allowed = process.env.ALLOWED_ORIGIN || origin || '*';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
  };
}

function getClientId(req) {
  const url = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
  const candidate = url.searchParams.get('clientId') || '';
  // This endpoint identifies anonymous game visitors, but does not pretend to be
  // a full account system. Replace this with your real session user ID later.
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{1,63}$/.test(candidate)) return null;
  return candidate;
}

module.exports = async function handler(req, res) {
  const headers = corsHeaders(req.headers.origin);
  Object.entries(headers).forEach(([key, value]) => res.setHeader(key, value));

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const clientId = getClientId(req);
  if (!clientId) {
    return res.status(400).json({ error: 'A valid clientId query parameter is required' });
  }
  if (!process.env.ABLY_API_KEY) {
    return res.status(500).json({ error: 'ABLY_API_KEY is not configured' });
  }
  if (/[<>]|keyName|secret/i.test(process.env.ABLY_API_KEY)) {
    return res.status(500).json({ error: 'ABLY_API_KEY contains a placeholder; paste the complete Root key from Ably' });
  }

  try {
    const rest = new Ably.Rest({ key: process.env.ABLY_API_KEY });
    const tokenRequest = await rest.auth.createTokenRequest({
      clientId,
      capability: CAPABILITY,
      ttl: 60 * 60 * 1000,
    });
    return res.status(200).json(tokenRequest);
  } catch (error) {
    console.error('Unable to create Ably token request', error);
    return res.status(500).json({ error: 'Unable to create Ably token request' });
  }
};
