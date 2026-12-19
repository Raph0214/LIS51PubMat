import { TRACKS, resolveTrackName } from '../props/catalog.js';
import { EVIDENCE_NAMES } from './evidence.js';

// Read the Markdown table so the design document remains the source of associations.
export function readClueMatrix(design) {
  const section = design.split('### Clue Matrix')[1]?.split(/^### /m)[0];
  const rows = section?.split(/\r?\n/).filter((line) => line.trim().startsWith('|'))
    .map((line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()));
  if (!rows || rows.length !== EVIDENCE_NAMES.length + 2) throw new Error('Invalid clue matrix');
  const tracks = rows[0].slice(1).map(resolveTrackName);
  if (tracks.length !== TRACKS.length || new Set(tracks).size !== TRACKS.length
    || tracks.some((track) => !track)) throw new Error('Invalid clue matrix tracks');
  const matrix = new Map();
  for (const [name, ...cells] of rows.slice(2)) {
    if (!EVIDENCE_NAMES.includes(name) || matrix.has(name) || cells.length !== tracks.length
      || cells.some((cell) => cell !== '' && cell !== '✓')) throw new Error('Invalid clue matrix row');
    matrix.set(name, new Set(tracks.filter((_, index) => cells[index] === '✓')));
  }
  return matrix;
}

export function deduceTracks(matrix, evidence) {
  return TRACKS.map((name) => {
    const possible = EVIDENCE_NAMES.every((clue) => {
      const status = evidence.get(clue);
      const associated = matrix.get(clue).has(name);
      return status === 'confirmed' ? associated : status === 'crossed-off' ? !associated : true;
    });
    return { name, status: possible ? 'possible' : 'eliminated' };
  });
}
