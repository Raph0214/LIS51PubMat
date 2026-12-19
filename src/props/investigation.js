import { normalizeName, TRACKS } from './catalog.js';
import { choose, createLocatorPools } from './locators.js';

export function planInvestigation(catalog, { random = Math.random, optionalChance }) {
  if (!Number.isFinite(optionalChance) || optionalChance < 0 || optionalChance > 1) {
    throw new Error('Optional context probability must be between 0 and 1');
  }
  const locators = createLocatorPools(catalog.groups, random);
  const targetTrack = choose(TRACKS, random);
  const clues = catalog.track.filter((prop) => prop.tracks.includes(targetTrack));
  const remaining = catalog.track.filter((prop) => !prop.tracks.includes(targetTrack));
  if (clues.length !== 3 || remaining.length !== 2) {
    throw new Error(`Expected three clues and two remaining objects for ${targetTrack}`);
  }
  const distractor = choose(remaining, random);
  const instances = [];

  function reserve(prop, template, role, message = null, required = true) {
    const locator = locators.take(prop.groups);
    if (!locator) {
      if (required) throw new Error(`No available locator for ${prop.name}`);
      return;
    }
    instances.push({ prop, template, locator, role, message });
  }

  for (const clue of clues) reserve(clue, clue.object, 'clue');
  reserve(distractor, distractor.object, 'distractor');

  const context = choose(catalog.context, random);
  const variantKey = normalizeName(distractor.name);
  const message = catalog.messages.get(variantKey).get(normalizeName(context.name));
  reserve(context, context.variants.get(variantKey), 'context', message);
  const optional = catalog.context.filter((prop) => prop !== context).map((prop) => {
    const selected = random() < optionalChance;
    if (selected) reserve(prop, prop.variants.get('base'), 'base', null, false);
    return { name: prop.name, selected };
  });

  for (const prop of catalog.environment) {
    for (let index = 0; index < prop.amount; index++) {
      const count = instances.length;
      reserve(prop, prop.object, 'environment', null, false);
      if (instances.length === count) break;
    }
  }
  return { targetTrack, distractor, optional, instances };
}
