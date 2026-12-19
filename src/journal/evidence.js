export const EVIDENCE_NAMES = [
  'Ledger',
  'Audit Trail',
  'Statistical Report',
  'Membership Agreement',
  'Preservation Sleeve',
];

export const EVIDENCE_STATUSES = [
  { value: 'unmarked', label: 'Unmarked' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'crossed-off', label: 'Crossed Off' },
];

export function createEvidenceStatuses() {
  const statuses = new Map();
  function reset() {
    for (const name of EVIDENCE_NAMES) statuses.set(name, 'unmarked');
  }
  reset();
  return {
    get(name) { return statuses.get(name); },
    set(name, status) {
      if (!statuses.has(name) || !EVIDENCE_STATUSES.some((entry) => entry.value === status)) {
        throw new Error('Unknown evidence or status');
      }
      statuses.set(name, status);
    },
    reset,
  };
}
