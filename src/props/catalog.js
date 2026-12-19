export const TRACKS = [
  'Librarianship',
  'Archiving',
  'Information Technology',
  'Health Information',
  'Legal Information',
  'Finance',
];

const trackNames = new Map([
  ...TRACKS.map((name) => [name, name]),
  ['IT', 'Information Technology'],
  ['Health', 'Health Information'],
  ['Legal', 'Legal Information'],
]);

export function resolveTrackName(name) {
  return trackNames.get(name);
}

export function propertyList(value) {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  return typeof value === 'string' ? value.split(',').map((item) => item.trim()).filter(Boolean) : [];
}

export function normalizeName(name) {
  return name.toLowerCase().replace(/\s+/g, '');
}

export function createPropCatalog(inspection, messages) {
  const byType = { environment: [], track: [], context: [] };
  const byName = new Map();
  for (const [name, object] of inspection.props) {
    const data = object.userData;
    const entry = {
      name, object, label: data.label, type: data.type, amount: data.amount,
      groups: propertyList(data.locators),
      tracks: propertyList(data.tracks).map((track) => {
        if (!trackNames.has(track)) throw new Error(`Unknown track ${track} on ${name}`);
        return trackNames.get(track);
      }),
      variants: new Map(),
    };
    if (!entry.label || !entry.groups.length) throw new Error(`Incomplete prop metadata on ${name}`);
    if (entry.type === 'environment' && (!Number.isInteger(entry.amount) || entry.amount < 0)) {
      throw new Error(`Invalid amount on ${name}`);
    }
    for (const group of entry.groups) {
      if (!inspection.groups.get(group)?.length) throw new Error(`Missing locator group ${group} for ${name}`);
    }
    byType[entry.type].push(entry);
    byName.set(name, entry);
    if (entry.type === 'context') entry.variants.set('base', object);
  }
  for (const { object, parent } of inspection.variants) {
    const entry = parent && byName.get(parent.userData.name ?? parent.name);
    if (entry?.type !== 'context') throw new Error(`Invalid parent for ${object.name}`);
    const key = normalizeName(object.userData.variant);
    if (entry.variants.has(key)) throw new Error(`Duplicate variant on ${entry.name}`);
    entry.variants.set(key, object);
  }
  for (const context of byType.context) {
    for (const clue of byType.track) {
      const key = normalizeName(clue.name);
      if (!context.variants.has(key) || !messages.get(key)?.has(normalizeName(context.name))) {
        throw new Error(`Missing variant or message for ${context.name} and ${clue.name}`);
      }
    }
  }
  return { ...byType, groups: inspection.groups, messages };
}
