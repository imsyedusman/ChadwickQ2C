'use client';

import * as React from 'react';
import { defaultRehypePlugins, Streamdown } from 'streamdown';
import { cn } from '@/lib/utils';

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
      // Streamdown puts list markers inside the text box, which breaks wrapped-line alignment.
      className={cn(
        'min-w-0 space-y-3 text-sm leading-relaxed wrap-break-word text-foreground',
        '[&_:is(h1,h2,h3,h4)]:mt-5 [&_:is(h1,h2,h3,h4)]:mb-2 [&_:is(h1,h2,h3,h4)]:text-base [&_:is(h1,h2,h3,h4)]:leading-snug [&>:first-child]:mt-0',
        '[&_:is(ul,ol)]:list-outside [&_:is(ul,ol)]:space-y-1 [&_:is(ul,ol)]:pl-5 [&_li]:py-0 [&_li]:pl-0.5 [&_li>p]:inline',
        '[&_[data-streamdown=table-wrapper]]:my-0 [&_[data-streamdown=table-wrapper]]:border-0 [&_[data-streamdown=table-wrapper]]:bg-transparent [&_[data-streamdown=table-wrapper]]:p-0'
      )}
    >
      {children}
    </Streamdown>
  );
});
