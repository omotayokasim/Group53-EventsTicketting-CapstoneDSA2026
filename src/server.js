import { loadConfig } from './config.js';
import { createApp } from './http/app.js';

const { port } = loadConfig();
const server = createApp();

server.listen(port, () => {
  console.log(`Event Ticketing server listening on http://localhost:${port}`);
});
