export function getTabStatus(conversations, current, openedAt, pendingSends, sendErrorAt, loadError) {
  let latestAt = Math.max(openedAt, sendErrorAt);
  let status = sendErrorAt > 0 ? 'error' : '';
  if (pendingSends) return 'running';

  const chats = current
    ? [current, ...conversations.filter((chat) => chat.id !== current.id)]
    : conversations;
  for (const chat of chats) {
    for (const job of [chat.run, chat.followup]) {
      if (job?.status === 'running') return 'running';
      const completedAt = Date.parse(job?.completed_at);
      if (completedAt >= latestAt) {
        latestAt = completedAt;
        if (job.error || job.status === 'error') status = 'error';
        else if (job.status === 'completed' || job.status === 'complete') status = 'ready';
        else status = '';
      }
    }
  }
  return loadError ? 'error' : status;
}
