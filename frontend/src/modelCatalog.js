export const PROVIDERS = [
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'gemini', label: 'Google Gemini API' },
];

export function providerFromModelId(id) {
  return id?.startsWith('gemini:') ? 'gemini' : 'openrouter';
}

export function visibleProviders(catalog) {
  const gemini = catalog?.providers?.find((provider) => provider.id === 'gemini');
  const openrouter = catalog?.providers?.find((provider) => provider.id === 'openrouter');
  const showGemini = gemini?.configured && gemini.available
    && catalog.models.some((model) => model.provider === 'gemini');
  return PROVIDERS.filter(({ id }) => id === 'gemini'
    ? showGemini
    : !showGemini || openrouter?.configured !== false);
}

export function settingsForCatalog(settings, catalog) {
  if (!settings || !catalog?.providers?.some((provider) => provider.id === 'gemini')) return settings;
  const providers = visibleProviders(catalog);
  if (providers.length === PROVIDERS.length) return settings;
  const provider = providers[0].id;
  const isVisible = (id) => providerFromModelId(id) === provider;
  const councilModels = settings.council_models.filter(isVisible);
  const fallback = catalog.models.find((model) => model.provider === provider)?.id;
  if (councilModels.length === 0 && fallback) councilModels.push(fallback);
  return {
    ...settings,
    council_models: councilModels,
    chairman_model: isVisible(settings.chairman_model) ? settings.chairman_model : (councilModels[0] || settings.chairman_model),
    web_search_models: settings.web_search_models.filter(isVisible),
  };
}

export function withModelCount(settings, id, count) {
  const current = settings.council_models;
  const first = current.indexOf(id);
  const before = first < 0 ? current : current.slice(0, first);
  const after = first < 0 ? [] : current.slice(first).filter((model) => model !== id);
  return {
    ...settings,
    council_models: [...before, ...Array(count).fill(id), ...after],
    web_search_models: count ? (settings.web_search_models || []) : (settings.web_search_models || []).filter((model) => model !== id),
  };
}

export function deAnonymizeText(text, labelToModel) {
  if (!labelToModel) return text;
  return text.replace(/Response [A-Z]+\b/g, (label) => {
    const model = labelToModel[label];
    return model ? `**${model.split('/')[1] || model}**` : label;
  });
}

export function modelPricing(model) {
  const perMillion = (value) => {
    if (value == null || value === '') return null;
    const price = Number(value) * 1_000_000;
    return Number.isFinite(price) && price >= 0 ? price : null;
  };
  const input = perMillion(model.pricing?.prompt);
  const output = perMillion(model.pricing?.completion);
  return { input, output, isVeryExpensive: input > 1 || output > 1 };
}

function fallbackModel(id) {
  const provider = providerFromModelId(id);
  const modelId = id.includes(':') ? id.split(':').slice(1).join(':') : id;
  return { id, provider, model_id: modelId, name: modelId, description: '', saved: true };
}

export function modelsForProvider(catalog, settings, provider, query = '') {
  const selected = new Set(settings?.council_models || []);
  const chairman = settings?.chairman_model;
  const byId = new Map((catalog?.models || []).map((model) => [model.id, model]));
  [...selected, chairman].filter(Boolean).forEach((id) => {
    if (!byId.has(id)) byId.set(id, fallbackModel(id));
  });
  const needle = query.trim().toLowerCase();
  return [...byId.values()]
    .filter((model) => model.provider === provider)
    .map((model) => {
      const isSelected = selected.has(model.id);
      const isChairman = chairman === model.id;
      const haystack = `${model.name} ${model.model_id}`.toLowerCase();
      const matchIndex = needle ? haystack.indexOf(needle) : 0;
      return { model, isSelected, isChairman, matchIndex };
    })
    .filter((item) => item.matchIndex >= 0 || item.isSelected || item.isChairman)
    .sort((a, b) => {
      return Number(b.isChairman) - Number(a.isChairman)
        || Number(b.isSelected) - Number(a.isSelected)
        || (Number(b.model.created) || 0) - (Number(a.model.created) || 0)
        || Math.max(a.matchIndex, 0) - Math.max(b.matchIndex, 0)
        || a.model.name.localeCompare(b.model.name);
    });
}
