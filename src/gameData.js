// Runtime game data transcribed from the authoritative GAME_DESIGN.md tables.
// tests/gameData.test.js checks these values against the document so they cannot drift.
export const CLUE_ASSOCIATIONS = {
  Ledger: ['Librarianship', 'Archiving', 'Health Information', 'Finance'],
  'Audit Trail': ['Archiving', 'Information Technology', 'Legal Information', 'Finance'],
  'Statistical Report': ['Librarianship', 'Information Technology', 'Finance'],
  'Membership Agreement': ['Librarianship', 'Information Technology', 'Health Information', 'Legal Information'],
  'Preservation Sleeve': ['Archiving', 'Health Information', 'Legal Information'],
};

export const CONTEXT_MESSAGES = {
  Ledger: {
    'Phone Message': "I think I left my ledger on your desk. Could you keep it there until I get back?",
    'Pocket Notebook': "Daniel's ledger is still at the office. Remind him to get it.",
    'Desk Calendar': "Meet with Daniel. He'll get his ledger.",
  },
  'Audit Trail': {
    'Phone Message': 'I left the audit trail documents at your office. I might need them again for the project, so please keep them safe.',
    'Pocket Notebook': 'Return the audit trail records to the project team.',
    'Desk Calendar': 'Follow up with James about his audit trail records.',
  },
  'Statistical Report': {
    'Phone Message': "Hey, I left the statistical report at your office after our meeting. I'll pick it up tomorrow.",
    'Pocket Notebook': "Return Ana's statistical report when she visits.",
    'Desk Calendar': "Meeting with Mark. Remind him to bring his statistical report.",
  },
  'Membership Agreement': {
    'Phone Message': 'I forgot to take my membership agreement when I left. Can you keep it for me?',
    'Pocket Notebook': 'Lisa still needs to get her membership agreement from the office.',
    'Desk Calendar': 'Remind Lisa to get her membership agreement.',
  },
  'Preservation Sleeve': {
    'Phone Message': "I left my preservation sleeve at your office. I'll get it when I visit again.",
    'Pocket Notebook': 'Sarah left her preservation sleeve at the office. Remind her to get it next time.',
    'Desk Calendar': 'Remind Sarah to get her preservation sleeve.',
  },
};
