import { normalizeName } from './catalog.js';

// Read the messages from the design document to keep a single source of truth.
export function readContextMessages(design) {
  const section = design.split('### Context Clue Messages')[1]?.split(/\n### /)[0];
  if (!section) throw new Error('Context clue messages are missing from GAME_DESIGN.md');
  const messages = new Map();
  let clue;
  for (const line of section.split(/\r?\n/)) {
    const heading = line.match(/^\*\*\d+\.\s+(.+?)\*\*$/);
    if (heading) {
      clue = normalizeName(heading[1]);
      messages.set(clue, new Map());
      continue;
    }
    const message = line.match(/^- \*\*(.+?):\*\* "(.*)"$/);
    if (clue && message) {
      const context = normalizeName(message[1]).replace(/message$/, '');
      messages.get(clue).set(context, message[2]);
    }
  }
  return messages;
}
