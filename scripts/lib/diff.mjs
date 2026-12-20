function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function deepDiff(before, after, options = {}) {
  const ignoreKeys = new Set(options.ignoreKeys || []);
  const limit = options.limit ?? 200;
  const changes = [];
  const walk = (a, b, pathParts) => {
    if (changes.length >= limit) return;
    if (a === b) return;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
      changes.push({ path: pathParts.join('.'), before: a, after: b });
      return;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b)) {
        changes.push({ path: pathParts.join('.'), before: a, after: b });
        return;
      }
      const max = Math.max(a.length, b.length);
      for (let i = 0; i < max; i += 1) {
        if (i >= a.length) changes.push({ path: [...pathParts, i].join('.'), before: undefined, after: b[i] });
        else if (i >= b.length) changes.push({ path: [...pathParts, i].join('.'), before: a[i], after: undefined });
        else walk(a[i], b[i], [...pathParts, i]);
        if (changes.length >= limit) return;
      }
      return;
    }
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      if (ignoreKeys.has(key)) continue;
      walk(a[key], b[key], [...pathParts, key]);
      if (changes.length >= limit) return;
    }
  };
  walk(before, after, []);
  return { same: changes.length === 0, changes };
}
