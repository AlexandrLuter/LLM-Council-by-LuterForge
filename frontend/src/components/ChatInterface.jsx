import Icon from './Icon';
import { useEffect, useRef, useState } from 'react';
import CouncilSettings from './CouncilSettings';
import { canAttachFiles, filesFromDrop, hasDraggedFiles } from '../dragDrop';
import MarkdownContent from './MarkdownContent';
import Stage1 from './Stage1';
import Stage2 from './Stage2';
import Stage3 from './Stage3';
import { CopyButton } from './MessageTools';
import UsageStats from './UsageStats';
import { formatDuration } from '../formatters';
import {
  countCharacters,
  getMessageCharacterLimit,
  modelsAtContextRisk,
} from '../messageLimits';
import './ChatInterface.css';

const STAGE_KEYS = {
  stage1: 'stage1Progress',
  stage2: 'stage2Progress',
  stage3: 'stage3Progress',
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 5;
const ACCEPTED_FILES = '.pdf,.txt,.md,.csv,.json,.xml,.png,.jpg,.jpeg,.webp,.gif';
const MIME_BY_EXTENSION = {
  csv: 'text/csv', gif: 'image/gif', jpeg: 'image/jpeg', jpg: 'image/jpeg',
  json: 'application/json', md: 'text/markdown', pdf: 'application/pdf',
  png: 'image/png', txt: 'text/plain', webp: 'image/webp', xml: 'application/xml',
};

function fileMimeType(file) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  return (MIME_BY_EXTENSION[extension] || file.type || '').split(';')[0];
}

function readFileAttachment(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(file.name));
    reader.onload = () => resolve({
      filename: file.name,
      mime_type: fileMimeType(file),
      size_bytes: file.size,
      data: String(reader.result).split(',', 2)[1],
    });
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes) {
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function shortModel(model) {
  const raw = model?.split(':').slice(1).join(':') || model || '';
  return raw.split('/').pop();
}

function stageUsageEntries(message, stage) {
  const models = message.progress?.[stage]?.models;
  if (models) return Object.values(models);
  return stage === 'stage3' ? (message.stage3 ? [message.stage3] : []) : (message[stage] || []);
}

function ProgressPanel({ progress, t, onExclude, maxAttempts, webModels, chairmanWeb, stage }) {
  const startedAt = Date.parse(progress?.started_at || '') || 0;
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (progress?.status !== 'running') return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [progress?.status]);
  if (!progress) return null;
  const models = Object.entries(progress.models || {});
  const done = models.filter(([, item]) => ['complete', 'error', 'excluded', 'stopped'].includes(item.status)).length;
  const pendingModels = models.filter(([, item]) => !['complete', 'error', 'excluded', 'stopped'].includes(item.status));
  const elapsed = Math.max(0, Math.round((now - startedAt) / 1000));
  return (
    <div className={`progress-panel ${progress.status}`} aria-live="polite">
      <div className="progress-summary">
        <span className={progress.status === 'running' ? 'spinner' : 'status-dot'} />
        <strong>{t('modelsFinished', { done, total: models.length })}</strong>
        <span>
          {progress.status === 'running'
            ? t('elapsed', { seconds: elapsed })
            : progress.duration_seconds != null
              ? t('stageDuration', { duration: formatDuration(progress.duration_seconds) })
              : t(progress.status === 'waiting' ? 'waiting' : 'finished')}
        </span>
      </div>
      {progress.status === 'running' && pendingModels.length > 0 && (
        <div className="awaiting-models">
          <span>{t('waitingForModels')}</span>
          <strong>{pendingModels.map(([model]) => shortModel(model)).join(', ')}</strong>
        </div>
      )}
      <div className="progress-bar"><span style={{ width: `${models.length ? (done / models.length) * 100 : 0}%` }} /></div>
      {models.some(([, item]) => item.usage) && <UsageStats entries={models.map(([, item]) => item)} t={t} />}
      <ul className="model-progress-list">
        {models.map(([model, item]) => (
          <li key={model} className={item.status}>
            <span><Icon name={item.status === 'complete' ? 'check' : item.status === 'error' ? 'alert' : item.status === 'excluded' ? 'close' : 'pending'} /></span>
            <b>{shortModel(model)}</b>
            {onExclude && item.status !== 'excluded' && <button type="button" className="model-exclude" aria-label={t('excludeModel', { model: shortModel(model) })} title={t('excludeModel', { model: shortModel(model) })} onClick={() => onExclude(model)}><Icon name="close" /></button>}
            {item.usage && <UsageStats entries={[item]} t={t} />}
            {(item.web_search ?? (stage === 'stage3' ? chairmanWeb : webModels.includes(model.replace(/#\d+$/, '')))) && <em className="tooltip-target" data-tooltip={t('tipWeb')}>{t('web')}</em>}
            <small>{item.status === 'retrying' ? t('retryStatus', { count: item.next_attempt || (item.attempt + 1), total: item.max_attempts || maxAttempts }) : item.status === 'error' ? t('failedAfterAttempts', { count: item.attempt || item.max_attempts || maxAttempts }) : item.attempt ? `${t('attemptCount', { count: item.attempt, total: item.max_attempts || maxAttempts })} · ${item.duration_seconds != null ? `${item.duration_seconds}s` : t('statusComplete')}` : item.duration_seconds != null ? `${item.duration_seconds}s` : t(item.status === 'excluded' ? 'statusExcluded' : item.status === 'stopped' ? 'statusStopped' : 'waiting')}</small>
            {item.error && <small className="model-error">{item.error === 'TimeoutError' ? t('modelTimedOut') : item.error}</small>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ChatInterface({
  conversation,
  onNewConversation,
  onSendMessage,
  onExcludeModel,
  onStopRun,
  isLoading,
  catalog,
  settings,
  onSettingsChange,
  draft,
  onDraftChange,
  tooltipsEnabled = true,
  t,
}) {
  const [attachments, setAttachments] = useState([]);
  const [attachmentError, setAttachmentError] = useState('');
  const [isReadingFiles, setIsReadingFiles] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [excludeTarget, setExcludeTarget] = useState(null);
  const messagesContainerRef = useRef(null);
  const fileInputRef = useRef(null);
  const dragDepthRef = useRef(0);
  useEffect(() => {
    if (messagesContainerRef.current) messagesContainerRef.current.scrollTop = 0;
  }, [conversation?.id]);
  useEffect(() => {
    setAttachments([]);
    setAttachmentError('');
    setSubmitError('');
  }, [conversation?.id]);

  const messageCharacterLimit = getMessageCharacterLimit(catalog);
  const characterCount = countCharacters(draft);
  const isOverCharacterLimit = characterCount > messageCharacterLimit;
  const isNearCharacterLimit = characterCount >= messageCharacterLimit * 0.9;
  const contextRisks = modelsAtContextRisk(catalog, settings, draft);
  const isFirstMessage = conversation?.messages?.length === 0;
  const isBusy = isLoading || conversation?.followup?.status === 'running' || isSubmitting;
  const canCompose = isFirstMessage || (conversation?.run?.status === 'completed' && conversation?.settings?.continue_with_chairman && conversation?.messages?.some((message) => message.stage3?.response && !message.stage3.error));

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!draft.trim() || isBusy || isReadingFiles || isOverCharacterLimit) return;
    setIsSubmitting(true);
    setSubmitError('');
    try {
      const result = await onSendMessage(draft, attachments);
      if (result?.ok) {
        setAttachments([]);
        setAttachmentError('');
      } else {
        setSubmitError(t('sendFailed', { message: result?.message || t('unknownError') }));
      }
    } catch (error) {
      setSubmitError(t('sendFailed', { message: error.message || t('unknownError') }));
    } finally {
      setIsSubmitting(false);
    }
  };

  const addFiles = async (files) => {
    setAttachmentError('');
    if (attachments.length + files.length > MAX_FILES) {
      setAttachmentError(t('maxFiles', { count: MAX_FILES }));
      return;
    }
    const unsupported = files.find((file) => !Object.values(MIME_BY_EXTENSION).includes(fileMimeType(file)));
    if (unsupported) {
      setAttachmentError(t('unsupportedFile', { filename: unsupported.name }));
      return;
    }
    const oversized = files.find((file) => file.size > MAX_FILE_BYTES || file.size === 0);
    if (oversized) {
      setAttachmentError(t('invalidSize', { filename: oversized.name }));
      return;
    }
    if ([...attachments, ...files].reduce((total, file) => total + (file.size_bytes || file.size), 0) > MAX_TOTAL_BYTES) {
      setAttachmentError(t('totalLimit'));
      return;
    }
    setIsReadingFiles(true);
    try {
      const encoded = await Promise.all(files.map(readFileAttachment));
      setAttachments((current) => [...current, ...encoded]);
    } catch (error) {
      setAttachmentError(t('readFailed', { filename: error.message }));
    } finally {
      setIsReadingFiles(false);
    }
  };

  const handleFiles = (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    addFiles(files);
  };

  const canAttach = canAttachFiles(conversation, isBusy);
  const handleDragEnter = (event) => {
    if (!canAttach || !hasDraggedFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  };
  const handleDragOver = (event) => {
    if (!canAttach || !hasDraggedFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const handleDragLeave = (event) => {
    if (!isDraggingFiles) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingFiles(false);
  };
  const handleDrop = (event) => {
    const files = filesFromDrop(event.dataTransfer);
    if (!canAttach || files.length === 0) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
    addFiles(files);
  };

  if (!conversation) {
    return <main className="chat-interface" id="main-content"><div className="empty-state"><h2>{t('welcome')}</h2><p>{t('createToStart')}</p><button type="button" className="empty-create" onClick={onNewConversation}><Icon name="add" /> {t('newConversation')}</button></div></main>;
  }

  return (
    <main className="chat-interface" id="main-content">
      <div className="messages-container" ref={messagesContainerRef}>
        {conversation.messages.length === 0 && <div className="empty-state"><h2>{t('startConversation')}</h2><p>{t('chooseCouncil')}</p></div>}
        {conversation.messages.map((message, index) => (
          <div key={index} className="message-group">
            {message.role === 'user' ? (
              <div className="user-message">
                <div className="message-label">{t('you')}</div>
                <div className="message-content">
                  <MarkdownContent>{message.content}</MarkdownContent>
                  {message.attachments?.length > 0 && (
                    <div className="message-attachments">
                      {message.attachments.map((file) => <span key={file.filename}><Icon name="attach" /> {file.filename} · {formatFileSize(file.size_bytes)}</span>)}
                    </div>
                  )}
                  <div className="message-tools"><CopyButton text={message.content} t={t} /></div>
                </div>
              </div>
            ) : message.role === 'chairman' ? (
              <div className="assistant-message">
                <div className="message-label">{t('chairman')}</div>
                {message.status === 'running' ? <p role="status">{t('chairmanThinking')}</p> : message.error ? <div className="stream-error">{message.error}</div> : <MarkdownContent>{message.content || ''}</MarkdownContent>}
              </div>
            ) : (
              <div className="assistant-message">
                <div className="message-label">{t('council')}</div>
                {(conversation.run?.status === 'running' || message.error) && ['stage1', 'stage2', 'stage3'].map((stage) => message.progress?.[stage] && (
                  <section className="stage-progress" key={stage}>
                    <h3>{t(STAGE_KEYS[stage])}</h3>
                    <ProgressPanel progress={message.progress[stage]} t={t} stage={stage} webModels={conversation.settings?.web_search_models || []} chairmanWeb={Boolean(conversation.settings?.chairman_web_search)} maxAttempts={conversation.settings?.max_attempts || 3} onExclude={conversation.run?.status === 'running' && conversation.run?.id === message.run_id && conversation.run?.current_stage === Number(stage.slice(-1)) ? (model) => setExcludeTarget({ runId: message.run_id, stage: Number(stage.slice(-1)), model }) : null} />
                  </section>
                ))}
                {message.error && <div className="stream-error">{t('runStopped', { message: message.error })}</div>}
                {message.stage3 && <Stage3 finalResponse={message.stage3} duration={message.timings?.stage3_seconds} usageEntries={stageUsageEntries(message, 'stage3')} t={t} />}
                {(message.stage1 || message.stage2) && (
                  <details className="council-evidence" open={!message.stage3}>
                    <summary>{t('inspectCouncil')}</summary>
                    {message.stage1 && <Stage1 responses={message.stage1} duration={message.timings?.stage1_seconds} usageEntries={stageUsageEntries(message, 'stage1')} t={t} />}
                    {message.stage2 && <Stage2 rankings={message.stage2} labelToModel={message.metadata?.label_to_model} aggregateRankings={message.metadata?.aggregate_rankings} duration={message.timings?.stage2_seconds} usageEntries={stageUsageEntries(message, 'stage2')} t={t} />}
                  </details>
                )}
                {message.timings?.total_seconds != null && (
                  <div className="total-duration">
                    <span>{t('totalDuration')}</span>
                    <strong>{formatDuration(message.timings.total_seconds)}</strong>
                    <UsageStats entries={['stage1', 'stage2', 'stage3'].flatMap((stage) => stageUsageEntries(message, stage))} t={t} />
                    <small>{t('usageScope')}</small>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {excludeTarget && <div className="confirmation-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setExcludeTarget(null); }}>
        <div className="confirmation-dialog" role="dialog" aria-modal="true" aria-labelledby="exclude-dialog-title" onKeyDown={(event) => { if (event.key === 'Escape') setExcludeTarget(null); }}>
          <h2 id="exclude-dialog-title">{t('excludeConfirm')}</h2>
          <p>{shortModel(excludeTarget.model)}</p>
          <div className="confirmation-actions">
            <button type="button" onClick={() => setExcludeTarget(null)}>{t('cancel')}</button>
            <button type="button" className="danger" autoFocus onClick={() => { onExcludeModel(excludeTarget.runId, excludeTarget.stage, excludeTarget.model); setExcludeTarget(null); }}>{t('exclude')}</button>
          </div>
        </div>
      </div>}
      {(isFirstMessage || isLoading || canCompose) && <div
        className={`composer-area ${isDraggingFiles ? 'dragging' : ''}`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDraggingFiles && <div className="drop-overlay" aria-live="polite"><Icon name="attach" /> {t('dropFiles')}</div>}
        {isFirstMessage && <CouncilSettings catalog={catalog} settings={settings} onChange={onSettingsChange} disabled={isBusy} tooltipsEnabled={tooltipsEnabled} t={t} />}
        {conversation.messages.length === 0 && (
          <div className="attachment-area" title={t('tipDrop')}>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_FILES}
            multiple
            className="visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={handleFiles}
            disabled={isBusy || isReadingFiles}
          />
          <span className="tooltip-target" data-tooltip={t('tipAttach')}>
            <button type="button" className="attach-button" onClick={() => fileInputRef.current?.click()} disabled={isBusy || isReadingFiles}>
              <Icon name="attach" /> {isReadingFiles ? t('readingFiles') : t('attach')}
            </button>
          </span>
          <span className="attachment-help">{t('attachmentHelp')}</span>
          {attachments.length > 0 && (
            <div className="selected-attachments">
              {attachments.map((file, index) => (
                <span key={`${file.filename}-${index}`}>
                  {file.filename} · {formatFileSize(file.size_bytes)}
                  <button type="button" aria-label={t('removeFile', { filename: file.filename })} onClick={() => setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Icon name="close" /></button>
                </span>
              ))}
            </div>
          )}
          {attachmentError && <div className="attachment-error" role="alert">{attachmentError}</div>}
          </div>
        )}
        {isLoading ? <button type="button" className="send-button stop-button" onClick={onStopRun}>{t('stopCouncil')}</button> : canCompose && <form className="input-form" onSubmit={handleSubmit}>
          <div className="input-column">
            <textarea
              className="message-input"
              aria-label={t('askQuestion')}
              placeholder={isFirstMessage ? t('askPlaceholder') : t('askChairman')}
              value={draft}
              onChange={(event) => {
                setSubmitError('');
                onDraftChange(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) handleSubmit(event);
              }}
              disabled={isBusy}
              aria-invalid={isOverCharacterLimit}
              aria-describedby="message-character-count composer-feedback"
              rows={3}
            />
            <div
              id="message-character-count"
              className={`character-count ${isOverCharacterLimit ? 'over-limit' : isNearCharacterLimit ? 'near-limit' : ''}`}
            >
              {t('characterCount', {
                count: characterCount.toLocaleString(),
                limit: messageCharacterLimit.toLocaleString(),
              })}
            </div>
            <div id="composer-feedback" className="composer-feedback">
              {isOverCharacterLimit && (
                <div className="composer-alert limit-alert" role="alert">
                  <strong>{t('messageTooLong', { limit: messageCharacterLimit.toLocaleString() })}</strong>
                  <span>{t(isFirstMessage ? 'messageTooLongFirstHelp' : 'messageTooLongHelp')}</span>
                </div>
              )}
              {contextRisks.length > 0 && !isOverCharacterLimit && (
                <div className="composer-alert context-alert" role="status">
                  <strong>{t('contextRiskTitle')}</strong>
                  <span>{t('contextRiskHelp')}</span>
                  <ul>
                    {contextRisks.map((risk) => (
                      <li key={risk.id}>
                        {t('contextRiskModel', {
                          model: risk.name,
                          estimated: risk.estimatedTokens.toLocaleString(),
                          limit: risk.contextLength.toLocaleString(),
                        })}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {submitError && <div className="composer-alert submit-alert" role="alert">{submitError}</div>}
            </div>
          </div>
          <button type="submit" className="send-button" disabled={!draft.trim() || isBusy || isReadingFiles || isOverCharacterLimit}>
            {isSubmitting ? t('sending') : t('send')}
          </button>
        </form>}
      </div>}
    </main>
  );
}
