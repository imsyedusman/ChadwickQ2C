import { SchneiderClient, schneiderConfig } from './schneider-client';

let client: SchneiderClient | undefined;

/** One client per process, so the token and request throttle are shared. */
export function getSchneiderClient(): SchneiderClient {
  client ??= new SchneiderClient({ ...schneiderConfig(), maxRetries: 1 });
  return client;
}
