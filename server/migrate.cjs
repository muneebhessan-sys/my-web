'use strict';

const path = require('node:path');
const { openDatabase } = require('./db.cjs');

const databasePath = path.resolve(process.env.DATABASE_PATH || path.join('.data', 'ams.sqlite'));
const database = openDatabase(databasePath);
const version = database.prepare('PRAGMA user_version').get().user_version;
database.close();
console.log(`Database schema is at version ${version}.`);
