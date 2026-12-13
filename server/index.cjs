'use strict';

const { loadConfig } = require('./config.cjs');
const { openDatabase } = require('./db.cjs');
const { createApiServer } = require('./api.cjs');

const config = loadConfig();
const database = openDatabase(config.databasePath);
const server = createApiServer({ database, config });

server.listen(config.port, config.host, () => {
  console.log(`AMS Works API listening on ${config.host}:${config.port}`);
});

function shutdown() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
