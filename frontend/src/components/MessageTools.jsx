import { useEffect, useRef, useState } from 'react';

export function CopyButton({ text, t }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const copy = async () => {
    await navigator.clipboard.writeText(text || '');
    setCopied(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <button type="button" className="copy-button" onClick={copy} disabled={!text}>
      {copied ? t('copied') : t('copy')}
    </button>
  );
}
