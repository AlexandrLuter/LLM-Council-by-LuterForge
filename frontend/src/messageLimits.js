export const FALLBACK_MESSAGE_CHARACTER_LIMIT = 240_000;

const CONTEXT_WARNING_RATIO = 0.8;
const ESTIMATED_CHARACTERS_PER_TOKEN = 2;

export function countCharacters(value = '') {
  return Array.from(value).length;
}

export function getMessageCharacterLimit(catalog) {
  const configured = Number(catalog?.limits?.message_characters);
  return Number.isFinite(configured) && configured > 0
    ? configured
    : FALLBACK_MESSAGE_CHARACTER_LIMIT;
}

export function estimateInputTokens(value = '') {
  return Math.ceil(countCharacters(value) / ESTIMATED_CHARACTERS_PER_TOKEN);
}

export function modelsAtContextRisk(catalog, settings, value = '') {
  const estimatedTokens = estimateInputTokens(value);
  if (!estimatedTokens) return [];

  const selectedIds = [...new Set([
    ...(settings?.council_models || []),
    settings?.chairman_model,
  ].filter(Boolean))];
  const modelsById = new Map((catalog?.models || []).map((model) => [model.id, model]));

  return selectedIds.flatMap((id) => {
    const model = modelsById.get(id);
    const contextLength = Number(model?.context_length);
    if (!Number.isFinite(contextLength) || contextLength <= 0) return [];
    if (estimatedTokens < contextLength * CONTEXT_WARNING_RATIO) return [];
    return [{
      id,
      name: model.name || model.model_id || id,
      contextLength,
      estimatedTokens,
    }];
  });
}
