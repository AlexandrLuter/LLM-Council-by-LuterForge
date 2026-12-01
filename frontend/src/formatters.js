export function formatDuration(seconds) {
  if (seconds == null) return '';
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60);
  return `${minutes}m ${remainder}s`;
}

export function summarizeUsage(entries) {
  let tokens = 0;
  let cost = 0;
  let tokenCount = 0;
  let costCount = 0;
  for (const entry of entries) {
    const usage = entry?.usage;
    if (Number.isInteger(usage?.total_tokens) && usage.total_tokens >= 0) {
      tokens += usage.total_tokens;
      tokenCount += 1;
    }
    if (typeof usage?.cost_usd === 'number' && Number.isFinite(usage.cost_usd) && usage.cost_usd >= 0) {
      cost += usage.cost_usd;
      costCount += 1;
    }
  }
  return {
    tokens: tokenCount ? tokens : null,
    cost: costCount ? cost : null,
    tokensComplete: tokenCount === entries.length && entries.length > 0,
    costComplete: costCount === entries.length && entries.length > 0,
  };
}

export function formatCost(cost) {
  return `$${new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(cost)}`;
}
