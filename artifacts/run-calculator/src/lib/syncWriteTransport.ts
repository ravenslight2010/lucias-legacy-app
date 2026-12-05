// Keepalive must be selected when a request starts: setting it only during
// beforeunload cannot protect an autosave that is already in flight.
const KEEPALIVE_BODY_LIMIT = 64 * 1024;

/** Transport permission only, never proof of acknowledgement or journal delivery. */
export function keepaliveForSyncWrite(body: string): boolean {
  return body.length <= KEEPALIVE_BODY_LIMIT
    && new TextEncoder().encode(body).byteLength <= KEEPALIVE_BODY_LIMIT;
}
