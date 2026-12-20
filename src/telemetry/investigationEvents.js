export function formatInvestigationDuration(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes ? `${minutes}m ${remainder}s` : `${remainder}s`;
}

export function createInvestigationEvents({ emit, now = () => globalThis.performance?.now?.() ?? Date.now() } = {}) {
  let current = null;

  function durationSeconds() {
    return Math.max(0, Math.floor((now() - current.startedAt) / 1000));
  }

  function end() {
    if (!current) return false;
    const data = { targetTrack: current.targetTrack, durationSeconds: durationSeconds() };
    emit?.('investigation_ended', data);
    current = null;
    return data;
  }

  return {
    start(targetTrack) {
      if (current) end();
      current = { targetTrack, startedAt: now() };
      emit?.('investigation_started', { targetTrack });
    },
    elapsedSeconds() { return current ? durationSeconds() : 0; },
    complete({ result, selectedTrack, evidenceStatuses, trackStatuses }) {
      if (!current) return false;
      const data = {
        result,
        targetTrack: current.targetTrack,
        selectedTrack,
        evidenceStatuses,
        trackStatuses,
        durationSeconds: durationSeconds(),
      };
      emit?.('investigation_completed', data);
      current = null;
      return data;
    },
    end,
    get active() { return current !== null; },
  };
}
