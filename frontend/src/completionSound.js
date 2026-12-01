let audioContext;

export function newlyCompletedRuns(previousStatuses, conversations) {
  return conversations.filter((item) => previousStatuses.get(item.id) === 'running' && item.run?.status === 'completed');
}

export function hasFinishedCouncil(conversation, runId) {
  const council = conversation?.messages?.find((message) => message.run_id === runId);
  return Boolean(council?.stage3?.response && !council.stage3.error
    && ['stage1', 'stage2', 'stage3'].every((stage) => council.progress?.[stage]?.status === 'complete'));
}

export async function playCompletionSound(AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext) {
  if (!AudioContextClass) return false;
  try {
    audioContext ||= new AudioContextClass();
    if (audioContext.state === 'suspended') await audioContext.resume();
    const notes = [[587.33, 0], [783.99, 0.14]];
    for (const [frequency, delay] of notes) {
      const start = audioContext.currentTime + delay;
      const oscillator = audioContext.createOscillator();
      const volume = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(0.035, start + 0.025);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
      oscillator.connect(volume);
      volume.connect(audioContext.destination);
      oscillator.onended = () => { oscillator.disconnect(); volume.disconnect(); };
      oscillator.start(start);
      oscillator.stop(start + 0.29);
    }
    return true;
  } catch {
    return false;
  }
}
