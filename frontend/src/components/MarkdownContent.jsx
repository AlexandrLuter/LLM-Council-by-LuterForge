import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const markdownPlugins = [remarkGfm];

export default function MarkdownContent({ children, className = '' }) {
  const classes = ['markdown-content', className].filter(Boolean).join(' ');

  return (
    <div className={classes}>
      <ReactMarkdown remarkPlugins={markdownPlugins}>{children || ''}</ReactMarkdown>
    </div>
  );
}
