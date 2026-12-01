import { formatCost, summarizeUsage } from '../formatters';

export default function UsageStats({ entries, t }) {
  const { tokens, cost, tokensComplete, costComplete } = summarizeUsage(entries);
  const tokenText = tokens === null ? t('usageUnavailable') : tokens.toLocaleString();
  const costText = cost === null ? t('usageUnavailable') : formatCost(cost);
  return (
    <span className="usage-stats">
      <span>{t('tokensSpent')}: {tokensComplete ? tokenText : tokens === null ? tokenText : t('knownSubtotal', { value: tokenText })}</span>
      <span>{t('costSpent')}: {costComplete ? costText : cost === null ? costText : t('knownSubtotal', { value: costText })}</span>
    </span>
  );
}
