import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './components/Icon';
import Sidebar from './components/Sidebar';
import ChatInterface from './components/ChatInterface';
import { api } from './api';
import { countCharacters, getMessageCharacterLimit } from './messageLimits';
import { translate } from './translations';
import { settingsForCatalog } from './modelCatalog';
import { hasFinishedCouncil, newlyCompletedRuns, playCompletionSound } from './completionSound';
import { getTabStatus } from './tabStatus';
import './App.css';

const POLL_INTERVAL_MS = 1200;
const NARROW_VIEWPORT = '(max-width: 720px)';
const savedTimeout = Number(window.localStorage.getItem('llm-council-timeout'));
const initialTimeout = savedTimeout >= 30 && savedTimeout <= 900 ? savedTimeout : 240;
const savedAttempts = Number(window.localStorage.getItem('llm-council-attempts'));
const initialAttempts = Number.isInteger(savedAttempts) && savedAttempts >= 1 && savedAttempts <= 99 ? savedAttempts : 3;

function App() {
  const [conversations, setConversations] = useState([]);
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [currentConversation, setCurrentConversation] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [settings, setSettings] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => !window.matchMedia(NARROW_VIEWPORT).matches);
  const [tabOpenedAt] = useState(() => Date.now());
  const [pendingSends, setPendingSends] = useState(0);
  const [sendErrorAt, setSendErrorAt] = useState(0);
  const [actionError, setActionError] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modelTimeout, setModelTimeout] = useState(initialTimeout);
  const [timeoutDraft, setTimeoutDraft] = useState(String(initialTimeout));
  const [modelAttempts, setModelAttempts] = useState(initialAttempts);
  const [attemptsDraft, setAttemptsDraft] = useState(String(initialAttempts));
  const [settingsStatus, setSettingsStatus] = useState('');
  const [appliedChecks, setAppliedChecks] = useState({});
  const [appliedButton, setAppliedButton] = useState('');
  const [openrouterKey, setOpenrouterKey] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [keysStatus, setKeysStatus] = useState('');
  const [keysSaving, setKeysSaving] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(() => window.localStorage.getItem('llm-council-sound') !== 'off');
  const [language, setLanguage] = useState(() => (
    window.localStorage.getItem('llm-council-language') === 'ru' ? 'ru' : 'en'
  ));
  const [tooltipsEnabled, setTooltipsEnabled] = useState(() => (
    window.localStorage.getItem('llm-council-tooltips') !== 'off'
  ));
  const currentConversationRef = useRef(null);
  const draftTimerRef = useRef(null);
  const draftSavePromiseRef = useRef(null);
  const dirtyDraftsRef = useRef(new Set());
  const settingsPanelRef = useRef(null);
  const settingsButtonRef = useRef(null);
  const knownRunsRef = useRef(new Map());
  const t = useCallback((key, values) => translate(language, key, values), [language]);
  const messageCharacterLimit = getMessageCharacterLimit(catalog);
  const tabStatus = getTabStatus(conversations, currentConversation, tabOpenedAt, pendingSends, sendErrorAt, loadError);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    const icon = document.querySelector('link[rel="icon"]');
    icon.href = `${import.meta.env.BASE_URL}parallel-answers${tabStatus ? `-${tabStatus}` : ''}.svg`;
  }, [tabStatus]);

  useEffect(() => {
    const viewport = window.matchMedia(NARROW_VIEWPORT);
    const onChange = (event) => setSidebarOpen(!event.matches);
    viewport.addEventListener('change', onChange);
    return () => viewport.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    currentConversationRef.current = currentConversation;
  }, [currentConversation]);

  useEffect(() => {
    if (!appliedButton) return undefined;
    const timer = window.setTimeout(() => setAppliedButton(''), 2200);
    return () => window.clearTimeout(timer);
  }, [appliedButton]);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    const onPointerDown = (event) => {
      if (!settingsPanelRef.current?.contains(event.target) && !settingsButtonRef.current?.contains(event.target)) {
        setSettingsOpen(false);
        setTimeoutDraft(String(modelTimeout));
        setAttemptsDraft(String(modelAttempts));
        setOpenrouterKey('');
        setGeminiKey('');
        setAppliedButton('');
        setKeysStatus('');
        setSettingsStatus('');
      }
    };
    const onEscape = (event) => {
      if (event.key === 'Escape') {
        if (settingsPanelRef.current?.contains(document.activeElement)) settingsButtonRef.current?.focus();
        setSettingsOpen(false);
        setTimeoutDraft(String(modelTimeout));
        setAttemptsDraft(String(modelAttempts));
        setOpenrouterKey('');
        setGeminiKey('');
        setAppliedButton('');
        setKeysStatus('');
        setSettingsStatus('');
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onEscape);
    };
  }, [settingsOpen, modelTimeout, modelAttempts]);

  const changeLanguage = (nextLanguage) => {
    setLanguage(nextLanguage);
    window.localStorage.setItem('llm-council-language', nextLanguage);
  };

  const toggleTooltips = () => {
    setTooltipsEnabled((enabled) => {
      window.localStorage.setItem('llm-council-tooltips', enabled ? 'off' : 'on');
      return !enabled;
    });
  };

  const toggleSound = () => {
    setSoundEnabled((enabled) => {
      window.localStorage.setItem('llm-council-sound', enabled ? 'off' : 'on');
      return !enabled;
    });
  };

  const changeTimeout = (value) => {
    setTimeoutDraft(value);
    setAppliedChecks((previous) => ({ ...previous, timeout: false }));
    setAppliedButton('');
  };

  const changeAttempts = (value) => {
    setAttemptsDraft(value);
    setAppliedChecks((previous) => ({ ...previous, attempts: false }));
    setAppliedButton('');
  };

  const applyNumber = (field) => {
    const value = Number(field === 'timeout' ? timeoutDraft : attemptsDraft);
    const min = field === 'timeout' ? 30 : 1;
    const max = field === 'timeout' ? 900 : 99;
    if (!Number.isInteger(value) || value < min || value > max) return;
    if (field === 'timeout') {
      setModelTimeout(value);
      window.localStorage.setItem('llm-council-timeout', String(value));
    } else {
      setModelAttempts(value);
      window.localStorage.setItem('llm-council-attempts', String(value));
    }
    setAppliedChecks((previous) => ({ ...previous, [field]: true }));
    setAppliedButton(field);
  };

  const runSettings = () => ({ ...(settings || catalog?.defaults), timeout_seconds: modelTimeout, max_attempts: modelAttempts });

  const changeChairmanContinuation = async (enabled) => {
    const conversationId = currentConversationRef.current?.id;
    if (!conversationId) {
      setSettings((previous) => ({ ...previous, continue_with_chairman: enabled }));
      setSettingsStatus(t('chairmanContinuationApplied'));
      return;
    }
    try {
      const updated = await api.setChairmanContinuation(conversationId, enabled);
      currentConversationRef.current = updated;
      setCurrentConversation(updated);
      setSettings((previous) => ({ ...previous, continue_with_chairman: enabled }));
      setSettingsStatus(t('chairmanContinuationApplied'));
    } catch (error) {
      setSettingsStatus(error.message);
    }
  };

  const saveApiKey = async (provider) => {
    const value = provider === 'openrouter' ? openrouterKey.trim() : geminiKey.trim();
    if (!value) return;
    setKeysStatus('');
    setKeysSaving(provider);
    try {
      await api.updateApiKeys({ [provider === 'openrouter' ? 'openrouter_api_key' : 'gemini_api_key']: value });
      const updatedCatalog = await api.listModels();
      setCatalog(updatedCatalog);
      setSettings((previous) => settingsForCatalog(previous, updatedCatalog));
      if (provider === 'openrouter') setOpenrouterKey(''); else setGeminiKey('');
      const active = updatedCatalog.providers?.find((item) => item.id === provider)?.active;
      setAppliedChecks((previous) => ({ ...previous, [provider]: Boolean(active) }));
      setAppliedButton(active ? provider : '');
      setKeysStatus(active ? '' : t('keyNotActive'));
    } catch (error) {
      setKeysStatus(`${t('keysSaveFailed')} ${error.message}`);
    } finally {
      setKeysSaving('');
    }
  };

  const loadConversations = useCallback(async () => {
    const items = await api.listConversations();
    const completed = newlyCompletedRuns(knownRunsRef.current, items);
    knownRunsRef.current = new Map(items.map((item) => [item.id, item.run?.status]));
    const current = currentConversationRef.current;
    setConversations(items.filter((item) => !(
      item.id === current?.id && current.messages.length === 0 && !current.draft?.trim()
    )));
    if (soundEnabled) {
      for (const item of completed) {
        const conversation = await api.getConversation(item.id).catch(() => null);
        if (hasFinishedCouncil(conversation, item.run?.id)) {
          await playCompletionSound();
        }
      }
    }
    return items;
  }, [soundEnabled]);

  const loadConversation = useCallback(async (conversationId, markViewed = true) => {
    let conversation = await api.getConversation(conversationId);
    const terminal = ['completed', 'error', 'stopped'].includes(conversation.run?.status);
    if (markViewed && terminal && conversation.run?.unread) {
      conversation = await api.markConversationViewed(conversationId);
    }
    if (dirtyDraftsRef.current.has(conversationId)) {
      const local = currentConversationRef.current;
      if (local?.id === conversationId) conversation.draft = local.draft;
    }
    return conversation;
  }, []);

  useEffect(() => {
    setLoadError(false);
    Promise.all([api.listConversations(), api.listModels()])
      .then(([items, modelCatalog]) => {
        setConversations(items);
        knownRunsRef.current = new Map(items.map((item) => [item.id, item.run?.status]));
        setCatalog(modelCatalog);
        setSettings(settingsForCatalog(modelCatalog.defaults, modelCatalog));
      })
      .catch((error) => { console.error('Failed to initialize:', error); setLoadError(true); });
  }, [loadAttempt]);

  useEffect(() => {
    if (!currentConversationId) return undefined;
    let cancelled = false;
    loadConversation(currentConversationId).then((conversation) => {
      if (cancelled) return;
      setCurrentConversation(conversation);
      setSettings(settingsForCatalog(conversation.settings || catalog?.defaults || null, catalog));
    }).catch((error) => console.error('Failed to load conversation:', error));
    return () => { cancelled = true; };
  }, [currentConversationId, catalog, loadConversation]);

  useEffect(() => {
    const poll = async () => {
      try {
        await loadConversations();
        const selectedId = currentConversationRef.current?.id;
        if (!selectedId) return;
        const latest = await loadConversation(selectedId);
        if (currentConversationRef.current?.id === selectedId) {
          setCurrentConversation(latest);
        }
      } catch (error) {
        console.error('Failed to refresh conversations:', error);
      }
    };
    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [loadConversation, loadConversations]);

  const saveDraft = useCallback(async (conversation) => {
    if (!conversation || !dirtyDraftsRef.current.has(conversation.id)) return;
    if (countCharacters(conversation.draft || '') > messageCharacterLimit) return;
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    const savedDraft = conversation.draft || '';
    const previousSave = draftSavePromiseRef.current;
    const saveRequest = (async () => {
      if (previousSave) await previousSave.catch(() => null);
      return api.updateDraft(conversation.id, savedDraft);
    })();
    draftSavePromiseRef.current = saveRequest;
    try {
      await saveRequest;
    } finally {
      if (draftSavePromiseRef.current === saveRequest) {
        draftSavePromiseRef.current = null;
      }
    }
    if (
      currentConversationRef.current?.id === conversation.id
      && currentConversationRef.current.draft === savedDraft
    ) {
      dirtyDraftsRef.current.delete(conversation.id);
    }
    setConversations((previous) => previous.map((item) => (
      item.id === conversation.id
        ? { ...item, has_draft: Boolean(conversation.draft?.trim()) }
        : item
    )));
  }, [messageCharacterLimit]);

  const handleDraftChange = (draft) => {
    const conversation = currentConversationRef.current;
    if (!conversation) return;
    const updated = { ...conversation, draft };
    currentConversationRef.current = updated;
    setCurrentConversation(updated);
    if (!draft.trim() && conversation.messages.length === 0) {
      setConversations((previous) => previous.filter((item) => item.id !== conversation.id));
    }
    dirtyDraftsRef.current.add(conversation.id);
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    if (countCharacters(draft) <= messageCharacterLimit) {
      draftTimerRef.current = window.setTimeout(() => {
        saveDraft(currentConversationRef.current).catch((error) => (
          console.error('Failed to save draft:', error)
        ));
      }, 450);
    }
  };

  const leaveCurrentConversation = async () => {
    const conversation = currentConversationRef.current;
    if (!conversation) return;
    await saveDraft(conversation);
    if (draftSavePromiseRef.current) await draftSavePromiseRef.current.catch(() => null);
    const isEmpty = conversation.messages.length === 0
      && !conversation.draft?.trim()
      && conversation.run?.status !== 'running';
    if (isEmpty) {
      const deleted = await api.deleteEmptyConversation(conversation.id);
      if (deleted) {
        setConversations((previous) => previous.filter((item) => item.id !== conversation.id));
      }
    }
  };

  const handleSelectConversation = async (conversationId) => {
    if (conversationId === currentConversationId) return;
    setActionError('');
    await leaveCurrentConversation();
    setCurrentConversation(null);
    setCurrentConversationId(conversationId);
    if (window.matchMedia(NARROW_VIEWPORT).matches) setSidebarOpen(false);
  };

  const handleNewConversation = async () => {
    try {
      setActionError('');
      await leaveCurrentConversation();
      const conversation = await api.createConversation(runSettings());
      setCurrentConversation(conversation);
      currentConversationRef.current = conversation;
      setCurrentConversationId(conversation.id);
      if (window.matchMedia(NARROW_VIEWPORT).matches) setSidebarOpen(false);
    } catch (error) {
      console.error('Failed to create conversation:', error);
      setActionError(t('createFailed'));
    }
  };

  const handleRenameConversation = async (id, title) => {
    await api.renameConversation(id, title);
    await loadConversations();
    if (id === currentConversationId) {
      setCurrentConversation((previous) => ({ ...previous, title }));
    }
  };

  const handleDeleteConversation = async (id) => {
    await api.deleteConversation(id);
    setConversations((previous) => previous.filter((conversation) => conversation.id !== id));
    if (id === currentConversationId) {
      setCurrentConversationId(null);
      setCurrentConversation(null);
      currentConversationRef.current = null;
    }
  };

  const handleSendMessage = async (content, attachments = []) => {
    const conversationId = currentConversationRef.current?.id;
    if (!conversationId || !settings) return { ok: false };
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    setPendingSends((count) => count + 1);
    try {
      if (draftSavePromiseRef.current) {
        await draftSavePromiseRef.current.catch(() => null);
      }
      const isFollowup = Boolean(currentConversationRef.current?.messages?.length);
      const result = isFollowup
        ? await api.sendChairmanMessage(conversationId, content)
        : await api.startMessage(conversationId, content, runSettings(), attachments);
      if (currentConversationRef.current?.id === conversationId) {
        currentConversationRef.current = result.conversation;
        setCurrentConversation(result.conversation);
      }
      if (!isFollowup) {
        knownRunsRef.current.set(conversationId, 'running');
      }
      dirtyDraftsRef.current.delete(conversationId);
      loadConversations().catch((error) => console.error('Failed to refresh conversations:', error));
      return { ok: true };
    } catch (error) {
      console.error('Failed to start council run:', error);
      setSendErrorAt(Date.now());
      const latest = await api.getConversation(conversationId).catch(() => null);
      if (currentConversationRef.current?.id === conversationId) {
        const restored = { ...(latest || currentConversationRef.current), draft: content };
        currentConversationRef.current = restored;
        setCurrentConversation(restored);
        dirtyDraftsRef.current.add(conversationId);
      }
      return { ok: false, message: error.message };
    } finally {
      setPendingSends((count) => count - 1);
    }
  };

  const handleExcludeModel = async (runId, stage, model) => {
    const conversationId = currentConversationRef.current?.id;
    if (!conversationId) return;
    try {
      const conversation = await api.excludeModel(conversationId, runId, stage, model);
      if (currentConversationRef.current?.id === conversationId) {
        currentConversationRef.current = conversation;
        setCurrentConversation(conversation);
      }
    } catch (error) {
      setActionError(`${t('excludeFailed')} ${error.message}`);
    }
  };

  const handleStopRun = async () => {
    const conversation = currentConversationRef.current;
    if (!conversation?.run?.id) return;
    try {
      const stopped = await api.stopRun(conversation.id, conversation.run.id);
      currentConversationRef.current = stopped;
      setCurrentConversation(stopped);
      await loadConversations();
    } catch (error) {
      setActionError(`${t('stopFailed')} ${error.message}`);
    }
  };

  const isLoading = currentConversation?.run?.status === 'running';

  return (
    <div className={`app ${tooltipsEnabled ? '' : 'tooltips-disabled'}`}>
      <a className="skip-link" href="#main-content">{t('skipToContent')}</a>
      <header className="top-bar">
        <button type="button" className="sidebar-toggle" title={t('conversations')} aria-label={t('conversations')} aria-controls="conversation-sidebar" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen((open) => !open)}><Icon name="menu" /></button>
        <div className="brand"><img src={`${import.meta.env.BASE_URL}parallel-answers.svg`} width="20" height="20" alt="" />LLM Council | LuterForge</div>
        <div className="top-controls">
          <button ref={settingsButtonRef} type="button" className="keys-toggle" aria-expanded={settingsOpen} aria-controls="app-settings-panel" onClick={() => {
            if (settingsOpen) {
              setTimeoutDraft(String(modelTimeout));
              setAttemptsDraft(String(modelAttempts));
              setOpenrouterKey('');
              setGeminiKey('');
              setAppliedButton('');
              setSettingsStatus('');
            }
            setSettingsOpen(!settingsOpen);
            setKeysStatus('');
          }}>
            {t('appSettings')}
          </button>
        </div>
      </header>
      <div id="app-settings-panel" className="api-keys-panel" ref={settingsPanelRef} inert={!settingsOpen}>
        <strong>{t('appSettings')}</strong>
        <label htmlFor="model-timeout">{t('modelTimeout')}</label>
        <div className="setting-input-row"><input id="model-timeout" name="model-timeout" type="number" min="30" max="900" step="1" autoComplete="off" value={timeoutDraft} onChange={(event) => changeTimeout(event.target.value)} />{appliedChecks.timeout && <span className="applied-check" aria-label={t('applied')}><Icon name="check" /></span>}</div>
        {(timeoutDraft !== String(modelTimeout) || appliedButton === 'timeout') && <button type="button" className={`setting-apply ${appliedButton === 'timeout' ? 'applied' : ''}`} disabled={appliedButton === 'timeout' || timeoutDraft === '' || !Number.isInteger(Number(timeoutDraft)) || Number(timeoutDraft) < 30 || Number(timeoutDraft) > 900} onClick={() => applyNumber('timeout')}>{appliedButton === 'timeout' ? t('applied') : t('apply')}</button>}
        <p>{t('modelTimeoutHelp')}</p>
        <label htmlFor="model-attempts">{t('modelAttempts')}</label>
        <div className="setting-input-row"><input id="model-attempts" type="number" min="1" max="99" step="1" value={attemptsDraft} onChange={(event) => changeAttempts(event.target.value)} />{appliedChecks.attempts && <span className="applied-check" aria-label={t('applied')}><Icon name="check" /></span>}</div>
        {(attemptsDraft !== String(modelAttempts) || appliedButton === 'attempts') && <button type="button" className={`setting-apply ${appliedButton === 'attempts' ? 'applied' : ''}`} disabled={appliedButton === 'attempts' || attemptsDraft === '' || !Number.isInteger(Number(attemptsDraft)) || Number(attemptsDraft) < 1 || Number(attemptsDraft) > 99} onClick={() => applyNumber('attempts')}>{appliedButton === 'attempts' ? t('applied') : t('apply')}</button>}
        <label className="setting-check"><input type="checkbox" checked={Boolean(settings?.continue_with_chairman)} onChange={(event) => changeChairmanContinuation(event.target.checked)} /> {t('continueWithChairman')}</label>
        {settingsStatus && <p role="status">{settingsStatus}</p>}
        <span className="settings-label">{t('language')}</span>
        <div className="language-control" role="group" aria-label={t('language')}>
          <button type="button" className={language === 'ru' ? 'active' : ''} onClick={() => changeLanguage('ru')} aria-pressed={language === 'ru'}>RU</button>
          <button type="button" className={language === 'en' ? 'active' : ''} onClick={() => changeLanguage('en')} aria-pressed={language === 'en'}>EN</button>
        </div>
        <button type="button" className="tooltip-toggle" aria-pressed={tooltipsEnabled} onClick={toggleTooltips}>{tooltipsEnabled ? t('tipsOn') : t('tipsOff')}</button>
        <label className="setting-check"><input type="checkbox" checked={soundEnabled} onChange={toggleSound} /> {t('completionSound')}</label>
        <div className="api-keys-form">
          <strong>{t('apiKeys')}</strong>
          <p>{t('keysHelp')}</p>
          <div className="provider-key-label"><label htmlFor="openrouter-api-key">OpenRouter</label><span tabIndex="0" className={`provider-status tooltip-target ${catalog?.providers?.find((provider) => provider.id === 'openrouter')?.active ? 'active' : 'inactive'}`} data-tooltip={t(catalog?.providers?.find((provider) => provider.id === 'openrouter')?.active ? 'providerActiveHelp' : 'providerInactiveHelp')}>{t(catalog?.providers?.find((provider) => provider.id === 'openrouter')?.active ? 'providerActive' : 'providerInactive')}</span></div>
          <input id="openrouter-api-key" type="password" autoComplete="off" value={openrouterKey} onChange={(event) => { setOpenrouterKey(event.target.value); setKeysStatus(''); setAppliedChecks((previous) => ({ ...previous, openrouter: false })); }} placeholder={catalog?.providers?.find((provider) => provider.id === 'openrouter')?.configured ? t('keyConfigured') : t('keyMissing')} />
          {(openrouterKey.trim() || appliedButton === 'openrouter') && <button type="button" className={`setting-apply ${appliedButton === 'openrouter' ? 'applied' : ''}`} disabled={Boolean(keysSaving) || appliedButton === 'openrouter'} onClick={() => saveApiKey('openrouter')}>{appliedButton === 'openrouter' ? t('applied') : keysSaving === 'openrouter' ? t('keysSaving') : t('apply')}</button>}
          <div className="provider-key-label"><label htmlFor="gemini-api-key">Google Gemini</label><span tabIndex="0" className={`provider-status tooltip-target ${catalog?.providers?.find((provider) => provider.id === 'gemini')?.active ? 'active' : 'inactive'}`} data-tooltip={t(catalog?.providers?.find((provider) => provider.id === 'gemini')?.active ? 'providerActiveHelp' : 'providerInactiveHelp')}>{t(catalog?.providers?.find((provider) => provider.id === 'gemini')?.active ? 'providerActive' : 'providerInactive')}</span></div>
          <input id="gemini-api-key" type="password" autoComplete="off" value={geminiKey} onChange={(event) => { setGeminiKey(event.target.value); setKeysStatus(''); setAppliedChecks((previous) => ({ ...previous, gemini: false })); }} placeholder={catalog?.providers?.find((provider) => provider.id === 'gemini')?.configured ? t('keyConfigured') : t('keyMissing')} />
          {(geminiKey.trim() || appliedButton === 'gemini') && <button type="button" className={`setting-apply ${appliedButton === 'gemini' ? 'applied' : ''}`} disabled={Boolean(keysSaving) || appliedButton === 'gemini'} onClick={() => saveApiKey('gemini')}>{appliedButton === 'gemini' ? t('applied') : keysSaving === 'gemini' ? t('keysSaving') : t('apply')}</button>}
          {keysStatus && <p role="status">{keysStatus}</p>}
        </div>
      </div>
      {actionError && <div className="app-error" role="alert">{actionError}<button type="button" onClick={() => setActionError('')} aria-label={t('dismissError')}><Icon name="close" /></button></div>}
      <div className="app-body">
        <Sidebar
          open={sidebarOpen}
          conversations={conversations}
          currentConversationId={currentConversationId}
          onSelectConversation={handleSelectConversation}
          onNewConversation={handleNewConversation}
          onRenameConversation={handleRenameConversation}
          onDeleteConversation={handleDeleteConversation}
          t={t}
        />
        {loadError && !catalog ? <main className="chat-interface" id="main-content"><div className="empty-state" role="alert"><h2>{t('loadFailed')}</h2><p>{t('loadFailedHelp')}</p><button type="button" className="empty-create" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>{t('retry')}</button></div></main> : <ChatInterface
          conversation={currentConversation}
          onNewConversation={handleNewConversation}
          onSendMessage={handleSendMessage}
          onExcludeModel={handleExcludeModel}
          onStopRun={handleStopRun}
          isLoading={isLoading}
          catalog={catalog}
          settings={settings}
          onSettingsChange={setSettings}
          draft={currentConversation?.draft || ''}
          onDraftChange={handleDraftChange}
          tooltipsEnabled={tooltipsEnabled}
          t={t}
        />}
      </div>
    </div>
  );
}

export default App;
