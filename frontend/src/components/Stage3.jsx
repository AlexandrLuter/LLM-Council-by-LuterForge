import MarkdownContent from './MarkdownContent';
import { CopyButton } from './MessageTools';
import { formatDuration } from '../formatters';
import UsageStats from './UsageStats';
import './Stage3.css';

export default function Stage3({ finalResponse, duration, usageEntries, t }) {
  if (!finalResponse) {
    return null;
  }

  return (
    <div className="stage stage3">
      <div className="stage-heading">
        <h3 className="stage-title">{t('stage3Title')}</h3>
        <div className="stage-metrics">
          {duration != null && <span>{t('stageDuration', { duration: formatDuration(duration) })}</span>}
          <UsageStats entries={usageEntries || [finalResponse]} t={t} />
        </div>
      </div>
      <div className="final-response">
        <div className="chairman-label">
          {t('chairmanLabel', { model: finalResponse.model.split('/')[1] || finalResponse.model })}
        </div>
        <UsageStats entries={[finalResponse]} t={t} />
        <MarkdownContent className="final-text">{finalResponse.response}</MarkdownContent>
        <div className="message-tools"><CopyButton text={finalResponse.response} t={t} /></div>
        {finalResponse.citations?.length > 0 && (
          <div className="response-sources">
            <strong>{t('webSources')}</strong>
            {finalResponse.citations.map((citation, index) => {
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
