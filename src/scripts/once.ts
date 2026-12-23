export function once<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  let pending = cache.get(key);
  if (!pending) {
    pending = load();
    pending.catch(() => cache.delete(key));
    cache.set(key, pending);
  }
  return pending;
}

export async function fetchOk(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  if (!response.ok) throw response.status;
  return response;
}

const texts = new Map<string, Promise<string>>();
export const fetchText = (path: string) =>
  once(texts, path, async () => (await fetchOk(path)).text());
