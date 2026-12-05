export function loadConfig(environment = process.env) {
  const rawPort = environment.PORT ?? '3000';
  const port = Number(rawPort);

  if (!/^\d+$/.test(rawPort) || !Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a whole number from 1 to 65535.');
  }

  const authTokenSecret = environment.AUTH_TOKEN_SECRET;
  if (typeof authTokenSecret !== 'string' || authTokenSecret.length < 32) {
    throw new Error('AUTH_TOKEN_SECRET must be set to at least 32 characters.');
  }

  return Object.freeze({ port, authTokenSecret });
}
