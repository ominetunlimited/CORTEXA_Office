const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The notification id carried in a push link (<site>/?n=<id>), or null if the link is not one of ours. */
export function notificationIdFromUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url) return null;
  try {
    const id = new URL(url, 'https://cortexa.invalid').searchParams.get('n');
    return id && UUID.test(id) ? id.toLowerCase() : null;
  } catch { return null; }
}
