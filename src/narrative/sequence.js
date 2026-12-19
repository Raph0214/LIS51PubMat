import { TRACKS } from '../props/catalog.js';

const messages = {
  introduction: [
    "When people hear Library and Information Science, they usually think of libraries and librarians.",
    "But LIS goes beyond that. Information is everywhere, and it needs to be organized, managed, preserved, and made accessible in many different settings.",
    "From libraries and archives to hospitals, law offices, financial institutions, and the technology sector, LIS has many different fields.",
    "LIS has many different fields and areas of application. This activity focuses on six tracks, each dealing with information in a different context.",
  ],
  instructions: [
    "Around this office, you'll find several objects. Each one can give you a clue about a particular LIS track.",
    "Look around by dragging your mouse or finger. Click or tap an object to inspect it.",
    "Use your journal to review the clues. You can confirm or eliminate evidence to narrow down the possible tracks.",
    "Once you've made your decision, select a track and submit your answer.",
    "Take your time. You can submit your answer whenever you're ready.",
  ],
  conclusion: [
    "Correct! You've identified the LIS track associated with the evidence.",
    "As you've seen, information work takes place in many different settings. It isn't limited to libraries or traditional librarianship.",
    "These six tracks are just some of the different paths within Library and Information Science. There's more to LIS than you might have initially thought.",
  ],
};

export function createNarrativeSequence() {
  let phase = 'menu';
  let index = 0;

  function advance() {
    if (messages[phase] && index < messages[phase].length - 1) {
      index++;
    } else {
      const next = {
        introduction: 'tracks', tracks: 'instructions', instructions: 'investigation', conclusion: 'credits',
      }[phase];
      if (next) {
        phase = next;
        index = 0;
      }
    }
    return phase;
  }

  return {
    advance,
    play() { if (phase === 'menu') { phase = 'introduction'; index = 0; } },
    mainMenu() { phase = 'menu'; index = 0; },
    conclude() {
      if (phase !== 'investigation') return false;
      phase = 'conclusion';
      index = 0;
      return true;
    },
    resume() {
      phase = 'investigation';
      index = 0;
    },
    get phase() { return phase; },
    get investigationActive() { return phase === 'investigation'; },
    get journalAvailable() { return phase === 'investigation' || phase === 'ended'; },
    get view() {
      if (phase === 'tracks') return { tracks: TRACKS, button: 'Continue' };
      if (phase === 'credits') return { credits: true, button: 'Return to Main Menu' };
      if (!messages[phase]) return null;
      const last = index === messages[phase].length - 1;
      const button = last && phase === 'instructions' ? 'Begin Investigation'
        : last && phase === 'conclusion' ? 'Finish' : 'Next';
      return { message: messages[phase][index], button };
    },
  };
}
