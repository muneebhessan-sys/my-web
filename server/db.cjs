'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const MIGRATIONS_DIRECTORY = path.join(__dirname, 'migrations');
const MIGRATIONS = [
  { version: 1, filename: '0001_core.sql' },
  { version: 2, filename: '0002_owner_app_state.sql' }
];

function openDatabase(databasePath) {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  }

  const database = new DatabaseSync(databasePath);
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
  `);

  try {
    migrateDatabase(database);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

function migrateDatabase(database) {
  const currentVersion = database.prepare('PRAGMA user_version').get().user_version;
  for (const migration of MIGRATIONS) {
    if (migration.version <= currentVersion) continue;

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIRECTORY, migration.filename), 'utf8');
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(sql);
      database.exec(`PRAGMA user_version = ${migration.version}`);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
}

module.exports = { openDatabase, migrateDatabase };
