// Error types with friendly i18n keys.
export class StravaError extends Error {
  constructor(kind, message, extra = {}) {
    super(message || kind);
    this.kind = kind; // 'auth' | 'rate-limited' | 'offline' | 'strava-down' | 'not-connected'
    Object.assign(this, extra);
  }
}
