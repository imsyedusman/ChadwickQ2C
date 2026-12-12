const trustedHosts = ['se.com', 'schneider-electric.com'];

/** An https link on a reviewed manufacturer host, with no embedded credentials. Safe to import on the client. */
export function trustedUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && trustedHosts.some(host => url.hostname === host || url.hostname.endsWith('.' + host));
  } catch { return false; }
}
