import Icon from './Icon';
import { memo, useEffect, useRef, useState } from 'react';
import { modelPricing, modelsForProvider, providerFromModelId, visibleProviders, withModelCount } from '../modelCatalog';
import './CouncilSettings.css';

const priceFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });

function Highlight({ text, query }) {
  if (!query) return text;
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return text;
  return <>{text.slice(0, index)}<mark>{text.slice(index, index + query.length)}</mark>{text.slice(index + query.length)}</>;
}

function ModelPrice({ model, t }) {
  const { input, output, isVeryExpensive } = modelPricing(model);
  const format = (price) => price === null ? t('priceUnavailable') : `$${priceFormat.format(price)}`;
  return (
    <div className="model-price">
      <span>{t('modelTokenPrice', { input: format(input), output: format(output) })}</span>
      {isVeryExpensive && <strong className="model-price-warning">{t('veryExpensiveModel')}</strong>}
      {model.provider === 'gemini' && <a href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noopener noreferrer">{t('geminiPricingLink')}</a>}
    </div>
  );
}

export default memo(function CouncilSettings({ catalog, settings, onChange, disabled, tooltipsEnabled, t }) {
  const [searches, setSearches] = useState({ openrouter: '', gemini: '' });
  const [countDrafts, setCountDrafts] = useState({});
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const toggleRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      if (rootRef.current?.contains(document.activeElement)) toggleRef.current?.focus();
      setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);
  if (!settings) return <div className="settings-loading">{t('loadingCatalog')}</div>;

  const selected = new Set(settings.council_models);
  const webModels = new Set(settings.web_search_models);
  const allWeb = settings.council_models.every((id) => webModels.has(id));
  const chairmanProvider = providerFromModelId(settings.chairman_model);
  const providers = visibleProviders(catalog)
    .sort((a, b) => Number(b.id === chairmanProvider) - Number(a.id === chairmanProvider));
  const toggleCouncil = (id) => {
    if (selected.has(id) && selected.size === 1) return;
    onChange(withModelCount(settings, id, selected.has(id) ? 0 : 1));
  };
  const changeCount = (id, value) => {
    const count = Number(value);
    if (/^[1-9]\d*$/.test(value) && Number.isSafeInteger(count)) {
      setCountDrafts((current) => ({ ...current, [id]: undefined }));
      onChange(withModelCount(settings, id, count));
    } else {
      setCountDrafts((current) => ({ ...current, [id]: value }));
    }
  };
  const toggleWeb = (id) => {
    const next = new Set(webModels);
    if (next.has(id)) next.delete(id); else next.add(id);
    onChange({ ...settings, web_search_models: [...next] });
  };

  return (
    <section className="council-settings" aria-label={t('setup')} ref={rootRef}>
      <button ref={toggleRef} type="button" className="settings-toggle" aria-controls="council-settings-panel" aria-expanded={open} onClick={() => setOpen((previous) => !previous)}>
        <span>{t('setup')}</span>
        <span>{t('setupSummary', { members: settings.council_models.length })} <Icon name="expand" /></span>
      </button>
      <div id="council-settings-panel" className={`settings-panel${providers.length === 1 ? ' single-provider' : ''}`} inert={!open}>
        {tooltipsEnabled && <span id="participant-count-help" hidden>{t('tipParticipantCount')}</span>}
        <div className="global-model-controls">
          <strong>{t('stage1Council')}</strong>
          <label className="tooltip-target" data-tooltip={t('tipWebAll')} title={t('tipWebAll')}>
            <input type="checkbox" checked={allWeb} onChange={() => onChange({ ...settings, web_search_models: allWeb ? [] : [...settings.council_models] })} disabled={disabled} />
            {t('webForAll')}
          </label>
          <label className="tooltip-target" data-tooltip={t('tipChairmanWeb')} title={t('tipChairmanWeb')}>
            <input type="checkbox" checked={settings.chairman_web_search} onChange={(event) => onChange({ ...settings, chairman_web_search: event.target.checked })} disabled={disabled} />
            {t('chairmanWeb')}
          </label>
        </div>
        <div className="provider-catalogs">
          {providers.map((provider) => {
            const search = searches[provider.id];
            const models = modelsForProvider(catalog, settings, provider.id, search);
            const providerStatus = catalog?.providers?.find((item) => item.id === provider.id);
            const selectedCount = settings.council_models.filter((id) => providerFromModelId(id) === provider.id).length;
            return (
              <section className="provider-catalog" key={provider.id}>
                <header>
                  <div className="tooltip-target" data-tooltip={t('tipProvider', { provider: provider.label })}>
                    <h4>{provider.label}</h4>
                    <span>{t('selected', { count: selectedCount })}</span>
                  </div>
                  {providerStatus && !providerStatus.configured && <em>{t('providerNotConfigured')}</em>}
                  {providerStatus && !providerStatus.available && <em>{t('providerUnavailable')}</em>}
                </header>
                <input
                  type="search"
                  className="model-search"
                  value={search}
                  aria-label={t('searchProvider', { provider: provider.label })}
                  onChange={(event) => setSearches((current) => ({ ...current, [provider.id]: event.target.value }))}
                  placeholder={t('searchProvider', { provider: provider.label })}
                  disabled={disabled}
                />
                <div className="model-list" aria-label={provider.label}>
                  {models.length === 0 && <div className="no-models">{t('noModels')}</div>}
                  {models.map(({ model, isSelected, isChairman }) => (
                    <div className={`model-option ${isSelected || isChairman ? 'selected' : ''}`} key={model.id}>
                      <div className="model-identity" title={model.description}>
                        <b><Highlight text={model.name} query={search.trim()} /></b>
                        <small><Highlight text={model.model_id} query={search.trim()} />{model.saved ? ` · ${t('savedModel')}` : ''}</small>
                        <ModelPrice model={model} t={t} />
                      </div>
                      <div className="model-roles">
                        <label className="tooltip-target" data-tooltip={t('tipCouncil')} title={t('tipCouncil')}>
                          <input type="checkbox" checked={isSelected} onChange={() => toggleCouncil(model.id)} disabled={disabled || (isSelected && selected.size === 1)} /> {t('councilMember')}
                        </label>
                        {isSelected && <div className="participant-count">
                          <span>{t('participantCount')}</span>
                          <button type="button" aria-label={t('decreaseParticipants', { model: model.name })} disabled={disabled || settings.council_models.filter((id) => id === model.id).length <= 1} onClick={() => changeCount(model.id, String(settings.council_models.filter((id) => id === model.id).length - 1))}><Icon name="minus" /></button>
                          <input
                            type="number" min="1" step="1" inputMode="numeric"
                            aria-label={t('participantCountFor', { model: model.name })}
                            aria-describedby={tooltipsEnabled ? 'participant-count-help' : undefined}
                            title={tooltipsEnabled ? t('tipParticipantCount') : undefined}
                            value={countDrafts[model.id] ?? String(settings.council_models.filter((id) => id === model.id).length)}
                            onChange={(event) => changeCount(model.id, event.target.value)}
                            onBlur={() => setCountDrafts((current) => ({ ...current, [model.id]: undefined }))}
                            disabled={disabled}
                          />
                          <button type="button" aria-label={t('increaseParticipants', { model: model.name })} disabled={disabled} onClick={() => changeCount(model.id, String(settings.council_models.filter((id) => id === model.id).length + 1))}><Icon name="add" /></button>
                        </div>}
                        <label className="tooltip-target" data-tooltip={t('tipWeb')} title={t('tipWeb')}>
                          <input type="checkbox" checked={webModels.has(model.id)} onChange={() => toggleWeb(model.id)} disabled={disabled || !isSelected} /> {t('web')}
                        </label>
                        <label className="tooltip-target" data-tooltip={t('tipChairman')} title={t('tipChairman')}>
                          <input type="radio" name="chairman-model" checked={isChairman} onChange={() => onChange({ ...settings, chairman_model: model.id })} disabled={disabled} /> {t('chairman')}
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </section>
  );
});
