'use strict';

const path = require('node:path');
const { openDatabase } = require('./db.cjs');
const { provisionOwner } = require('./auth.cjs');

async function main() {
  const email = process.env.OWNER_EMAIL || '';
  const password = process.env.OWNER_PASSWORD || '';
  if (!email || !password) {
    throw new Error('Set OWNER_EMAIL and OWNER_PASSWORD in the private environment before provisioning.');
  }
  const databasePath = path.resolve(process.env.DATABASE_PATH || path.join('.data', 'ams.sqlite'));
  const database = openDatabase(databasePath);
  try {
    await provisionOwner(database, email, password);
    console.log('The single owner account was provisioned.');
  } finally {
    database.close();
  }
}

main().catch(error => {
  console.error(error.code === 'OWNER_ALREADY_PROVISIONED'
    ? 'An owner already exists; no account or password was changed.'
    : 'Owner provisioning failed. Check the configuration and requirements.');
  process.exitCode = 1;
});
