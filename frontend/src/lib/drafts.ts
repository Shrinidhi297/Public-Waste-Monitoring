const prefix = 'pwm_draft_';
const ttl = 24 * 60 * 60 * 1000;
type Draft = {
  ward: string;
  category: string;
  description: string;
  pinned: boolean;
  latitude: number;
  longitude: number;
  address: string;
  issue: 'full' | 'overflowing' | 'damaged';
  key: string;
};
export function readDraft(owner: string): Partial<Draft> {
  if (!owner) return {};
  const key = prefix + owner;
  try {
    const store = window.sessionStorage;
    const data = JSON.parse(store.getItem(key) || '{}');
    const now = Date.now();
    if (
      data?.expires > now &&
      data.expires <= now + ttl &&
      Number.isFinite(data.expires) &&
      typeof data.key === 'string'
    )
      return data;
    store.removeItem(key);
  } catch {
    /* Storage may be unavailable or corrupt. */
  }
  return {};
}
export function storeDraft(owner: string, draft: Draft) {
  if (!owner) throw Error('No signed in user');
  const { ward, category, description, pinned, latitude, longitude, address, issue, key } = draft;
  window.sessionStorage.setItem(
    prefix + owner,
    JSON.stringify({
      ward,
      category,
      description,
      pinned,
      latitude,
      longitude,
      address,
      issue,
      key,
      expires: Date.now() + ttl,
    }),
  );
}
export function discardDraft(owner: string) {
  try {
    window.sessionStorage.removeItem(prefix + owner);
  } catch {
    /* Storage disabled */
  }
}
export function clearDrafts(keep = '') {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      const store = window[name];
      for (const key of Object.keys(store)) {
        if (key.startsWith(prefix) && (name === 'localStorage' || !keep || key !== prefix + keep))
          store.removeItem(key);
      }
    } catch {
      /* Storage disabled */
    }
  }
  if (keep) readDraft(keep);
}
