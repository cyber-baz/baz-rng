const Ably = require('ably');
const { randomUUID, timingSafeEqual } = require('node:crypto');

const CHANNEL = 'bazs-rng-global-luck';
const MAX_MULTIPLIER = 10000;
const MAX_DURATION_MINUTES = 60;

function json(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).json(body);
}

function matchesAdminKey(supplied, expected) {
  if (typeof supplied !== 'string' || !expected) return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body !== 'string') return null;
  try { return JSON.parse(req.body); } catch { return null; }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Method not allowed' });
  }
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    return json(res, 415, { error: 'Content-Type must be application/json.' });
  }
  if (!process.env.GLOBAL_LUCK_ADMIN_KEY) {
    return json(res, 503, { error: 'Global luck is not configured. Set GLOBAL_LUCK_ADMIN_KEY in the Vercel project environment and redeploy.' });
  }
  if (!process.env.ABLY_API_KEY) {
    return json(res, 503, { error: 'ABLY_API_KEY is not configured on the server.' });
  }
  const authorization = req.headers.authorization || '';
  const suppliedKey = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!matchesAdminKey(suppliedKey, process.env.GLOBAL_LUCK_ADMIN_KEY)) {
    return json(res, 401, { error: 'Invalid global-luck admin key.' });
  }

  const body = readBody(req);
  if (!body || !['activate', 'reset'].includes(body.action)) {
    return json(res, 400, { error: 'Provide action "activate" or "reset".' });
  }

  let multiplier = 1;
  let durationMinutes = 0;
  if (body.action === 'activate') {
    if (!Number.isInteger(body.multiplier) || body.multiplier < 1 || body.multiplier > MAX_MULTIPLIER) {
      return json(res, 400, { error: `multiplier must be an integer from 1 to ${MAX_MULTIPLIER}.` });
    }
    if (!Number.isInteger(body.durationMinutes) || body.durationMinutes < 1 || body.durationMinutes > MAX_DURATION_MINUTES) {
      return json(res, 400, { error: `durationMinutes must be an integer from 1 to ${MAX_DURATION_MINUTES}.` });
    }
    multiplier = body.multiplier;
    durationMinutes = body.durationMinutes;
  }

  const issuedAt = Date.now();
  const state = {
    version: 1,
    eventId: randomUUID(),
    multiplier,
    issuedAt,
    expiresAt: body.action === 'reset' ? issuedAt : issuedAt + durationMinutes * 60 * 1000,
  };

  try {
    const ably = new Ably.Rest({ key: process.env.ABLY_API_KEY });
    await ably.channels.get(CHANNEL).publish('state', state);
    return json(res, 200, { ok: true, state });
  } catch (error) {
    console.error('Unable to broadcast global luck state', error);
    return json(res, 502, { error: 'Unable to publish global luck right now.' });
  }
};
