import { useState } from 'react';
import MarkdownContent from './MarkdownContent';
import { CopyButton } from './MessageTools';
import { formatDuration } from '../formatters';
import UsageStats from './UsageStats';
import { deAnonymizeText } from '../modelCatalog';
import './Stage2.css';

export default function Stage2({ rankings, labelToModel, aggregateRankings, duration, usageEntries, t }) {
  const [activeTab, setActiveTab] = useState(0);

  if (!rankings || rankings.length === 0) {
    return null;
  }

  return (
    <div className="stage stage2">
      <div className="stage-heading">
        <h3 className="stage-title">{t('stage2Title')}</h3>
        <div className="stage-metrics">
          {duration != null && <span>{t('stageDuration', { duration: formatDuration(duration) })}</span>}
          <UsageStats entries={usageEntries || rankings} t={t} />
        </div>
      </div>

      <h4>{t('rawEvaluations')}</h4>
      <p className="stage-description">
        {t('stage2Description')}
      </p>

      <div className="tabs">
        {rankings.map((rank, index) => (
          <button
            key={index}
            className={`tab ${activeTab === index ? 'active' : ''}`}
            aria-pressed={activeTab === index}
            onClick={() => setActiveTab(index)}
          >
            {rank.model.split('/')[1] || rank.model}
          </button>
        ))}
      </div>

      <div className="tab-content">
        <div className="ranking-model">
          {rankings[activeTab].model}
        </div>
        <UsageStats entries={[rankings[activeTab]]} t={t} />
        <MarkdownContent className="ranking-content">
          {deAnonymizeText(rankings[activeTab].ranking, labelToModel)}
        </MarkdownContent>
        <div className="message-tools"><CopyButton text={rankings[activeTab].ranking} t={t} /></div>

        {rankings[activeTab].citations?.length > 0 && (
          <div className="response-sources">
            <strong>{t('webSources')}</strong>
            {rankings[activeTab].citations.map((citation, index) => {
              const source = citation.url_citation || citation;
              const url = source.url || source.uri;
              return url ? <a key={url} href={url} target="_blank" rel="noreferrer">{source.title || t('source', { index: index + 1 })}</a> : null;
            })}
          </div>
        )}

        {rankings[activeTab].parsed_ranking &&
         rankings[activeTab].parsed_ranking.length > 0 && (
          <div className="parsed-ranking">
            <strong>{t('extractedRanking')}</strong>
            <ol>
              {rankings[activeTab].parsed_ranking.map((label, i) => (
                <li key={i}>
                  {labelToModel && labelToModel[label]
                    ? labelToModel[label].split('/')[1] || labelToModel[label]
                    : label}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {aggregateRankings && aggregateRankings.length > 0 && (
        <div className="aggregate-rankings">
          <h4>{t('aggregateRankings')}</h4>
          <p className="stage-description">
            {t('aggregateDescription')}
          </p>
          <div className="aggregate-list">
            {aggregateRankings.map((agg, index) => (
              <div key={index} className="aggregate-item">
                <span className="rank-position">#{index + 1}</span>
                <span className="rank-model">
                  {agg.model.split('/')[1] || agg.model}
                </span>
                <span className="rank-score">
                  {t('average', { value: agg.average_rank.toFixed(2) })}
                </span>
                <span className="rank-count">
                  ({t('votes', { count: agg.rankings_count })})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
