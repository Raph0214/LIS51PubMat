import { normalizeName } from './catalog.js';
import { CONTEXT_MESSAGES } from '../gameData.js';

export const contextMessages = new Map(Object.entries(CONTEXT_MESSAGES).map(([clue, contexts]) => [
  normalizeName(clue),
  new Map(Object.entries(contexts).map(([context, message]) => [normalizeName(context).replace(/message$/, ''), message])),
]));
