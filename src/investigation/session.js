import { TRACKS } from '../props/catalog.js';

export function createInvestigationSession() {
  let target = null;
  let selected = null;
  let result = null;
  return {
    start(targetTrack) {
      if (!TRACKS.includes(targetTrack)) throw new Error('Unknown target track');
      target = targetTrack;
      selected = result = null;
    },
    select(track) {
      if (!target || result || !TRACKS.includes(track)) return false;
      selected = selected === track ? null : track;
      return true;
    },
    clearSelection() {
      if (!result) selected = null;
    },
    submit() {
      if (result) return { error: 'This investigation is complete.' };
      if (!target) return { error: 'The investigation is still loading.' };
      if (!selected) return { error: 'Select a track before submitting.' };
      result = selected === target ? 'success' : 'incorrect';
      return { result };
    },
    get selected() { return selected; },
    get result() { return result; },
    get completed() { return result !== null; },
  };
}
