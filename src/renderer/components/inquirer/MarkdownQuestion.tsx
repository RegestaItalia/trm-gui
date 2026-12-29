import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ReadmeRenderer } from '../ReadmeRenderer';

// the text comes from trm-core (and the user): never assume it's clean or small
const MAX_PREVIEW_LENGTH = 200_000;

/**
 * Markdown editor with preview, rendered for questions with a `markdown` ui.
 */
export function MarkdownQuestion({
  value,
  onChange,
  onSubmit,
}: {
  value: unknown;
  onChange: (text: string) => void;
  onSubmit: () => void;
}): JSX.Element {
  const text = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);

  return (
    <Tabs defaultValue="write" className="w-full">
      <TabsList>
        <TabsTrigger value="write">Write</TabsTrigger>
        <TabsTrigger value="preview">Preview</TabsTrigger>
      </TabsList>
      <TabsContent value="write">
        <Textarea
          value={text}
          onChange={event => onChange(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); onSubmit(); } }}
          rows={16}
          autoFocus
          className="min-h-[320px] font-mono text-sm"
        />
      </TabsContent>
      <TabsContent value="preview">
        <div className="min-h-[320px] max-h-[480px] overflow-auto rounded-lg border border-input px-4 py-3 text-left">
          {!text.trim() ? (
            <p className="text-sm text-muted-foreground">Nothing to preview.</p>
          ) : text.length > MAX_PREVIEW_LENGTH ? (
            <p className="text-sm text-muted-foreground">Text is too long to preview.</p>
          ) : (
            <ReadmeRenderer content={text} untrusted />
          )}
        </div>
      </TabsContent>
    </Tabs>
  );
}
