import { useState } from 'react';
import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';

const SAFE_URL_PROTOCOLS = /^(https?:|mailto:)/i;

type MarkdownNode = { type: string; value?: string; children?: MarkdownNode[]; data?: { hProperties?: Record<string, unknown> } };

const ALERT_MARKER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i;

const ALERT_STYLES: Record<string, { label: string; border: string; text: string }> = {
  note: { label: 'Note', border: 'border-sky-600', text: 'text-sky-700 dark:text-sky-400' },
  tip: { label: 'Tip', border: 'border-emerald-600', text: 'text-emerald-700 dark:text-emerald-400' },
  important: { label: 'Important', border: 'border-violet-600', text: 'text-violet-700 dark:text-violet-400' },
  warning: { label: 'Warning', border: 'border-amber-600', text: 'text-amber-700 dark:text-amber-400' },
  caution: { label: 'Caution', border: 'border-red-600', text: 'text-red-700 dark:text-red-400' },
};

/** GitHub alerts (`> [!NOTE]`): drops the marker and passes the alert type to the `blockquote` component. */
function remarkAlerts() {
  const visit = (node: MarkdownNode): void => {
    if (node.type === 'blockquote') {
      const paragraph = node.children?.[0];
      const text = paragraph?.type === 'paragraph' ? paragraph.children?.[0] : undefined;
      const marker = text?.type === 'text' ? ALERT_MARKER.exec(text.value ?? '') : null;
      if (text && marker) {
        text.value = (text.value ?? '').slice(marker[0].length);
        // `cite` goes through the sanitizer, which strips unknown attributes
        node.data = { ...node.data, hProperties: { cite: `https://alert.invalid/${marker[1].toLowerCase()}` } };
      }
    }
    node.children?.forEach(visit);
  };
  return visit;
}

/** Remote image (https only, see the CSP in index.html); shows its description when it can't be loaded. */
function RemoteImage({ src, alt, title, width, height }: React.ComponentProps<'img'>): JSX.Element {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || !/^https:/i.test(src) || failedSrc === src) {
    return <span className="rounded bg-muted px-1.5 py-0.5 text-xs">[image{alt ? `: ${alt}` : ''}]</span>;
  }
  // the stylesheet resets image sizes to auto: sizes set in the document need an inline style
  const toSize = (value: number | string | undefined): number | string | undefined => (
    value === undefined ? undefined : /^\d+$/.test(String(value)) ? Number(value) : String(value)
  );
  return (
    <img
      src={src}
      alt={alt ?? ''}
      title={title}
      referrerPolicy="no-referrer"
      className="inline-block max-w-full align-middle"
      style={{ width: toSize(width), height: toSize(height) }}
      onError={() => setFailedSrc(src)}
    />
  );
}

const SHARED_COMPONENTS: Components = {
  img: ({ node: _node, ...props }) => <RemoteImage {...props} />,
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto">
      <table className="border-collapse text-left">{children}</table>
    </div>
  ),
  blockquote: ({ children, cite }) => {
    const alert = ALERT_STYLES[/^https:\/\/alert\.invalid\/(\w+)$/.exec(cite ?? '')?.[1] ?? ''];
    if (!alert) return <blockquote>{children}</blockquote>;
    return (
      <div role="note" className={cn('my-4 border-l-4 pl-4', alert.border)}>
        <p className={cn('font-semibold', alert.text)}>{alert.label}</p>
        {children}
      </div>
    );
  },
};

const REMARK_PLUGINS: Options['remarkPlugins'] = [remarkGfm, remarkAlerts];
// HTML inside the markdown is rendered, always sanitized (GitHub's rules): no scripts, styles or event handlers
const REHYPE_PLUGINS: Options['rehypePlugins'] = [rehypeRaw, rehypeSanitize];

// untrusted content: web and mail links open in the default browser (the main process never lets a link
// navigate the app window), other links are shown as text
const UNTRUSTED_COMPONENTS: Components = {
  ...SHARED_COMPONENTS,
  a: ({ children, href }) => (href && SAFE_URL_PROTOCOLS.test(href.trim()) ? (
    <a href={href} target="_blank" rel="noopener noreferrer" title={href} className="cursor-pointer">
      {children}
    </a>
  ) : (
    <span className="text-primary underline underline-offset-2" title={href || undefined}>
      {children}
    </span>
  )),
};

// trusted content (changelogs): links open in the default browser too, never in the app window
const TRUSTED_COMPONENTS: Components = {
  ...SHARED_COMPONENTS,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" title={href || undefined}>
      {children}
    </a>
  ),
};

function untrustedUrlTransform(url: string): string {
  return SAFE_URL_PROTOCOLS.test(url.trim()) ? url : '';
}

export function ReadmeRenderer({
  content,
  untrusted,
  emptyText = 'No changelog entries are available.',
}: {
  content: string;
  untrusted?: boolean;
  /** Shown when the content is empty. */
  emptyText?: string;
}): JSX.Element {
  if (!content.trim()) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <article className="break-words text-sm leading-6 text-muted-foreground [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 [&_blockquote]:border-l-2 [&_blockquote]:border-primary/40 [&_blockquote]:pl-4 [&_blockquote]:italic [&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_h1]:mt-6 [&_h1]:text-2xl [&_h1]:font-semibold [&_h1]:leading-tight [&_h1]:text-foreground [&_h1:first-child]:mt-0 [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:leading-tight [&_h2]:text-foreground [&_h2:first-child]:mt-0 [&_h3]:mt-5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-foreground [&_hr]:my-6 [&_hr]:border-border [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-6 [&_p]:my-3 [&_p:first-child]:mt-0 [&_pre]:my-4 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted/60 [&_pre]:p-4 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-1.5 [&_th]:border [&_th]:border-border [&_th]:bg-muted/60 [&_th]:px-3 [&_th]:py-1.5 [&_th]:font-semibold [&_th]:text-foreground [&_ul]:my-3 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6">
      {untrusted ? (
        <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={UNTRUSTED_COMPONENTS} urlTransform={untrustedUrlTransform}>
          {content}
        </ReactMarkdown>
      ) : (
        <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={TRUSTED_COMPONENTS}>{content}</ReactMarkdown>
      )}
    </article>
  );
}
