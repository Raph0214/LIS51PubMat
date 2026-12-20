export function formatInvestigationDuration(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes ? `${minutes}m ${remainder}s` : `${remainder}s`;
}

export function createInvestigationEvents({ emit, now = () => globalThis.performance?.now?.() ?? Date.now() } = {}) {
  let current = null;
  let hasStartedBefore = false;
  let restartPrepared = false;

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
      if (hasStartedBefore && !restartPrepared) emit?.('investigation_restarted', {});
      restartPrepared = false;
      current = { targetTrack, startedAt: now() };
      hasStartedBefore = true;
      emit?.('investigation_started', { targetTrack });
    },
    prepareRestart() {
      const ended = end();
      if (hasStartedBefore) emit?.('investigation_restarted', {});
      restartPrepared = hasStartedBefore;
      return ended;
    },
    complete({ result, selectedTrack, evidenceStatuses }) {
      if (!current) return false;
      const data = {
        result,
        targetTrack: current.targetTrack,
        selectedTrack,
        evidenceStatuses,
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
