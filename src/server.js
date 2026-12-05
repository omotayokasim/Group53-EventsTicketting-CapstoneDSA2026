import { loadConfig } from './config.js';
import { createApp } from './http/app.js';
import { createSqliteRepository } from './repositories/sqlite.js';

const { port, authTokenSecret, ticketTokenSecret } = loadConfig();
const repository = createSqliteRepository();
const server = createApp({
  repository,
  tokenSecret: authTokenSecret,
  ticketTokenSecret
});

server.on('close', () => repository.close());

server.listen(port, () => {
  console.log(`Event Ticketing server listening on http://localhost:${port}`);
});
