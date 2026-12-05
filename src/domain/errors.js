export class DomainError extends Error {
  constructor(message, code = 'DOMAIN_ERROR', details) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    if (details && typeof details === 'object' && !Array.isArray(details)) {
      this.details = Object.freeze({ ...details });
    }
  }
}
