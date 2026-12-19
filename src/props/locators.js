export function choose(items, random) {
  return items[Math.floor(random() * items.length)];
}

// Each node has one availability state, even when several groups reference it.
export function createLocatorPools(groups, random = Math.random) {
  const pools = new Map([...groups].map(([name, nodes]) => [name, new Set(nodes)]));
  return {
    take(groupNames) {
      const candidates = new Set();
      for (const name of groupNames) {
        for (const node of pools.get(name) ?? []) candidates.add(node);
      }
      if (!candidates.size) return null;
      const node = choose([...candidates], random);
      for (const pool of pools.values()) pool.delete(node);
      return node;
    },
  };
}
