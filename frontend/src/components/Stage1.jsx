import { useState } from 'react';
import MarkdownContent from './MarkdownContent';
import { CopyButton } from './MessageTools';
import { formatDuration } from '../formatters';
import UsageStats from './UsageStats';
import './Stage1.css';

export default function Stage1({ responses, duration, usageEntries, t }) {
  const [activeTab, setActiveTab] = useState(0);

  if (!responses || responses.length === 0) {
    return null;
  }

  return (
    <div className="stage stage1">
      <div className="stage-heading">
        <h3 className="stage-title">{t('stage1Title')}</h3>
        <div className="stage-metrics">
          {duration != null && <span>{t('stageDuration', { duration: formatDuration(duration) })}</span>}
          <UsageStats entries={usageEntries || responses} t={t} />
        </div>
      </div>

      <div className="tabs">
        {responses.map((resp, index) => (
          <button
            key={index}
            className={`tab ${activeTab === index ? 'active' : ''}`}
            aria-pressed={activeTab === index}
            onClick={() => setActiveTab(index)}
          >
            {resp.model.split('/')[1] || resp.model}
          </button>
        ))}
      </div>

      <div className="tab-content">
        <div className="model-name">{responses[activeTab].model}</div>
        <UsageStats entries={[responses[activeTab]]} t={t} />
        <MarkdownContent className="response-text">
          {responses[activeTab].response}
        </MarkdownContent>
        <div className="message-tools"><CopyButton text={responses[activeTab].response} t={t} /></div>
        {responses[activeTab].citations?.length > 0 && (
          <div className="response-sources">
            <strong>{t('webSources')}</strong>
            {responses[activeTab].citations.map((citation, index) => {
              const source = citation.url_citation || citation;
              const url = source.url || source.uri;
              return url ? <a key={url} href={url} target="_blank" rel="noreferrer">{source.title || t('source', { index: index + 1 })}</a> : null;
            })}
          </div>
        )}
      </div>
    </div>
  );
}
