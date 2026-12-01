import { useEffect, useState } from 'react';
import Icon from './Icon';
import { api } from '../api';
import './Sidebar.css';

export default function Sidebar({
  open,
  conversations,
  currentConversationId,
  onSelectConversation,
  onNewConversation,
  onRenameConversation,
  onDeleteConversation,
  t,
}) {
  const [editingId, setEditingId] = useState(null);
  const [title, setTitle] = useState('');
  const [actionError, setActionError] = useState('');
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!search.trim()) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api.searchConversations(search.trim()).then((results) => {
        if (!cancelled) { setSearchResults(results); setSearching(false); }
      }).catch(() => {
        if (!cancelled) { setSearchResults([]); setSearching(false); }
      });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [search]);

  const visibleConversations = search.trim() ? searchResults : conversations;

  const startRename = (event, conversation) => {
    event.stopPropagation();
    setEditingId(conversation.id);
    setTitle(conversation.title || t('newConversation'));
  };
  const submitRename = async (event, id) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      if (title.trim()) await onRenameConversation(id, title.trim());
      setEditingId(null);
      setActionError('');
    } catch {
      setActionError(t('chatActionFailed'));
    }
  };
  const remove = async (event, conversation) => {
    event.stopPropagation();
    if (window.confirm(t('deleteConfirm', { title: conversation.title || t('newConversation') }))) {
      try {
        await onDeleteConversation(conversation.id);
        setActionError('');
      } catch {
        setActionError(t('chatActionFailed'));
      }
    }
  };

  return (
    <aside className="sidebar" id="conversation-sidebar" inert={!open} aria-label={t('conversations')}>
      <div className="sidebar-header">
        <button className="new-conversation-btn" onClick={onNewConversation}><Icon name="add" /> {t('newConversation')}</button>
        <input className="conversation-search" type="search" aria-label={t('searchChats')} placeholder={t('searchChats')} value={search} onChange={(event) => { setSearch(event.target.value); setSearching(Boolean(event.target.value.trim())); }} />
      </div>
      {actionError && <div className="sidebar-error" role="alert">{actionError}</div>}
      <div className="conversation-list">
        {visibleConversations.length === 0 ? <div className="no-conversations">{search.trim() ? t(searching ? 'searching' : 'noSearchResults') : t('noConversations')}</div> : visibleConversations.map((conversation) => (
          <div
            key={conversation.id}
            className={`conversation-item ${conversation.id === currentConversationId ? 'active' : ''}`}
          >
            {editingId === conversation.id ? (
              <form onSubmit={(event) => submitRename(event, conversation.id)} className="rename-form">
                <input value={title} onChange={(event) => setTitle(event.target.value)} autoFocus aria-label={t('renameChat')} onKeyDown={(event) => { if (event.key === 'Escape') setEditingId(null); }} />
              </form>
            ) : (
              <button type="button" className="conversation-select" onClick={() => onSelectConversation(conversation.id)} aria-current={conversation.id === currentConversationId ? 'page' : undefined}>
              <span className="conversation-heading">
                <div className="conversation-title">{conversation.title || t('newConversation')}</div>
                {conversation.run?.status === 'running' && (
                  <span className="conversation-run-status" aria-label={t('stageOfThree', { stage: conversation.run.current_stage || 1 })}>
                    <span className="sidebar-spinner" />
                    {conversation.run.current_stage || 1}/3
                  </span>
                )}
                {conversation.run?.status === 'completed' && conversation.run.unread && (
                  <span className="conversation-unread" title={t('readyToView')} aria-label={t('readyToView')} />
                )}
                {conversation.run?.status === 'error' && conversation.run.unread && (
                  <span className="conversation-unread error" title={t('runNeedsAttention')} aria-label={t('runNeedsAttention')} />
                )}
              </span>
              <span className="conversation-meta">
                {t('messages', { count: conversation.message_count })}
                {conversation.has_draft && ` · ${t('draftSaved')}`}
              </span>
              {conversation.preview && <span className="conversation-snippet">{conversation.preview}</span>}
              </button>
            )}
            <div className="conversation-row">
              <span className="conversation-actions">
                <button title={t('renameChat')} aria-label={t('renameChat')} onClick={(event) => startRename(event, conversation)}><Icon name="edit" /></button>
                <button title={t('deleteChat')} aria-label={t('deleteChat')} onClick={(event) => remove(event, conversation)}><Icon name="trash" /></button>
              </span>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
