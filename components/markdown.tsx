'use client';

import * as React from 'react';
import { defaultRehypePlugins, Streamdown } from 'streamdown';

// Streamdown's defaults parse raw HTML. Replies can quote uploaded documents, so leave that
// plugin out and drop images, which would otherwise request arbitrary URLs.
const rehypePlugins = [defaultRehypePlugins.sanitize, defaultRehypePlugins.harden];

/** Official AI Elements Message pattern: replies are rendered with Streamdown. */
export const Markdown = React.memo(function Markdown({
  children,
  isStreaming = false,
}: {
  children: string;
  isStreaming?: boolean;
}) {
  return (
    <Streamdown
      skipHtml
      rehypePlugins={rehypePlugins}
      disallowedElements={['img']}
      isAnimating={isStreaming}
      controls={{ table: false, mermaid: false }}
      className="min-w-0 text-sm leading-relaxed text-foreground [&_h1]:text-base [&_h2]:text-sm [&_h3]:text-sm"
    >
      {children}
    </Streamdown>
  );
});
