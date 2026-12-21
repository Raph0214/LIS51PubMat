import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TRACKS, resolveTrackName } from '../src/props/catalog.js';
import { EVIDENCE_NAMES, createEvidenceStatuses } from '../src/journal/evidence.js';
import { clueMatrix, deduceTracks } from '../src/journal/deduction.js';
import { CLUE_ASSOCIATIONS } from '../src/gameData.js';

const design = readFileSync(new URL('../GAME_DESIGN.md', import.meta.url), 'utf8');
const matrix = clueMatrix;
function documentedMatrix(source) {
  const section = source.split('### Clue Matrix')[1]?.split(/^### /m)[0];
  const rows = section?.split(/\r?\n/).filter((line) => line.trim().startsWith('|'))
    .map((line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()));
  assert.ok(rows, 'clue matrix exists in GAME_DESIGN.md');
  return new Map(rows.slice(2).map(([clue, ...cells]) => [
    clue,
    new Set(rows[0].slice(1).filter((_, index) => cells[index] === '✓').map(resolveTrackName)),
  ]));
}
const expectedClues = [
  ['Ledger', 'Statistical Report', 'Membership Agreement'],
  ['Ledger', 'Audit Trail', 'Preservation Sleeve'],
  ['Audit Trail', 'Statistical Report', 'Membership Agreement'],
  ['Ledger', 'Membership Agreement', 'Preservation Sleeve'],
  ['Audit Trail', 'Membership Agreement', 'Preservation Sleeve'],
  ['Ledger', 'Audit Trail', 'Statistical Report'],
];

function possible(evidence) {
  return deduceTracks(matrix, evidence).filter((track) => track.status === 'possible').map((track) => track.name);
}

test('runtime clue associations match the authoritative design matrix', () => {
  const documented = documentedMatrix(design);
  for (const [index, track] of TRACKS.entries()) {
    assert.deepEqual(EVIDENCE_NAMES.filter((clue) => matrix.get(clue).has(track)).sort(), expectedClues[index].slice().sort());
  }
  for (const clue of EVIDENCE_NAMES) assert.deepEqual([...matrix.get(clue)], [...documented.get(clue)]);
  assert.deepEqual(Object.keys(CLUE_ASSOCIATIONS), EVIDENCE_NAMES);
});

test('confirmed, eliminated and unmarked decisions filter tracks', () => {
  const evidence = createEvidenceStatuses();
  assert.deepEqual(possible(evidence), TRACKS);
  evidence.set('Ledger', 'confirmed');
  assert.deepEqual(possible(evidence), [TRACKS[0], TRACKS[1], TRACKS[3], TRACKS[5]]);
  evidence.set('Audit Trail', 'eliminated');
  assert.deepEqual(possible(evidence), [TRACKS[0], TRACKS[3]]);
  evidence.set('Ledger', 'unmarked');
  assert.deepEqual(possible(evidence), [TRACKS[0], TRACKS[3]]);
  evidence.set('Audit Trail', 'unmarked');
  assert.deepEqual(possible(evidence), TRACKS);
});

test('all combinations use only the current evidence and can eliminate every track', () => {
  const evidence = createEvidenceStatuses();
  const values = ['unmarked', 'confirmed', 'eliminated'];
  for (let combination = 0; combination < 3 ** EVIDENCE_NAMES.length; combination++) {
    let remaining = combination;
    for (const clue of EVIDENCE_NAMES) {
      evidence.set(clue, values[remaining % 3]);
      remaining = Math.floor(remaining / 3);
    }
    const expected = TRACKS.filter((_, index) => EVIDENCE_NAMES.every((clue) => {
      const status = evidence.get(clue);
      return status === 'unmarked' || (status === 'confirmed') === expectedClues[index].includes(clue);
    }));
    assert.deepEqual(possible(evidence), expected);
  }
  evidence.reset();
  for (const clue of ['Ledger', 'Audit Trail', 'Membership Agreement']) evidence.set(clue, 'confirmed');
  assert.deepEqual(possible(evidence), []);
  evidence.set('Membership Agreement', 'unmarked');
  assert.deepEqual(possible(evidence), [TRACKS[1], TRACKS[5]]);
  evidence.reset();
  assert.deepEqual(possible(evidence), TRACKS);
});

test('hidden investigation data cannot affect deductions', () => {
  const evidence = createEvidenceStatuses();
  evidence.set('Ledger', 'confirmed');
  const publicEvidence = {
    get: (clue) => evidence.get(clue),
    get targetTrack() { throw new Error('Hidden target accessed'); },
  };
  assert.deepEqual(deduceTracks(matrix, publicEvidence), deduceTracks(matrix, evidence));
});
