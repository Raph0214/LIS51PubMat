import { TRACKS, resolveTrackName } from '../props/catalog.js';
import { EVIDENCE_NAMES } from './evidence.js';
import { CLUE_ASSOCIATIONS } from '../gameData.js';

export const clueMatrix = new Map(EVIDENCE_NAMES.map((clue) => [
  clue,
  new Set((CLUE_ASSOCIATIONS[clue] ?? []).map(resolveTrackName)),
]));

export function deduceTracks(matrix, evidence) {
  return TRACKS.map((name) => {
    const possible = EVIDENCE_NAMES.every((clue) => {
      const status = evidence.get(clue);
      const associated = matrix.get(clue).has(name);
      return status === 'confirmed' ? associated : status === 'eliminated' ? !associated : true;
    });
    return { name, status: possible ? 'possible' : 'eliminated' };
  });
}
