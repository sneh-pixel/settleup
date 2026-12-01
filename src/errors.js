/** Bad input from the client: becomes HTTP 400 with the message shown to the user. */
export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
  }
}

/** Requested thing doesn't exist (or belongs to another group): HTTP 404. */
export class NotFoundError extends Error {
  constructor(what) {
    super(`${what} not found`);
    this.name = 'NotFoundError';
    this.status = 404;
  }
}
