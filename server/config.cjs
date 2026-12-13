'use strict';

const path = require('node:path');

function loadConfig(env = process.env) {
  const appEnv = env.APP_ENV || 'development';
  const sessionSecret = env.SESSION_SECRET || '';
  if (Buffer.byteLength(sessionSecret, 'utf8') < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 bytes.');
  }

  const publicOrigin = env.PUBLIC_ORIGIN || 'http://127.0.0.1:3000';
  let parsedOrigin;
  try {
    parsedOrigin = new URL(publicOrigin);
  } catch {
    throw new Error('PUBLIC_ORIGIN must be an absolute URL.');
  }
  if (parsedOrigin.origin !== publicOrigin.replace(/\/$/, '')) {
    throw new Error('PUBLIC_ORIGIN must not contain a path or query string.');
  }
  if (appEnv === 'production' && parsedOrigin.protocol !== 'https:') {
    throw new Error('PUBLIC_ORIGIN must use HTTPS in production.');
  }

  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const ttlSeconds = Number(env.SESSION_TTL_SECONDS || 28800);
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 300 || ttlSeconds > 604800) {
    throw new Error('SESSION_TTL_SECONDS must be between 300 and 604800.');
  }

  return {
    appEnv,
    host: env.HOST || '127.0.0.1',
    port,
    publicOrigin: parsedOrigin.origin,
    databasePath: path.resolve(env.DATABASE_PATH || path.join('.data', 'ams.sqlite')),
    sessionSecret,
    sessionTtlSeconds: ttlSeconds,
    secureCookies: appEnv === 'production'
  };
}

module.exports = { loadConfig };
