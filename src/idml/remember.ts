/**
 * What was made before for one of `owner`, or what is made of it now, to be made again where that fails.
 * Where someone else is at it and fails, as they may stop, it is made here after all.
 */
export function remembered<O extends object, K, V>(cache: WeakMap<O, Map<K, Promise<V>>>, owner: O, key: K, make: () => Promise<V>): Promise<V> {
  const known = cache.get(owner) ?? new Map<K, Promise<V>>();
  cache.set(owner, known);
  const before = known.get(key);
  // Whoever else waited for it may have begun again already, and may stop as well.
  if (before) return before.catch(() => remembered(cache, owner, key, make));
  const own = make();
  known.set(key, own);
  own.catch(() => known.delete(key));
  return own;
}
