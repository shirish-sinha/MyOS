import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import { sanitizeVisibleText } from '../../utils/formatters';

/**
 * Render markdown safely.
 * Uses `remark-gfm` for tables, strikethrough, task lists, etc.
 * Uses `rehype-sanitize` to strip any potentially unsafe HTML.
 * Sanitizes internal technical labels, observation/memory IDs, and raw markers.
 */
export const MarkdownRenderer: React.FC<{ content: string }> = ({ content }) => {
  const sanitized = sanitizeVisibleText(content);
  return (
    <div className="whitespace-pre-wrap">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
      >
        {sanitized}
      </ReactMarkdown>
    </div>
  );
};
