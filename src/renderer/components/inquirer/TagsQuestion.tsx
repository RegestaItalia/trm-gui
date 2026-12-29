import { useState } from 'react';
import { X } from 'lucide-react';
import { Input } from '@/components/ui/input';

function applyCase(value: string, textCase?: 'upper' | 'lower'): string {
  if (textCase === 'upper') return value.toUpperCase();
  if (textCase === 'lower') return value.toLowerCase();
  return value;
}

/**
 * Chip input, rendered for questions with a `tags` ui.
 */
export function TagsQuestion({
  value,
  onChange,
  onSubmit,
  textCase,
}: {
  value: unknown;
  onChange: (tags: string[]) => void;
  onSubmit: () => void;
  textCase?: 'upper' | 'lower';
}): JSX.Element {
  const [draft, setDraft] = useState('');
  // A new question can render before LoggerPage's effect replaces the previous
  // question's value. Only accept actual tags so a preceding table value (for
  // example author objects) can never be rendered as a React child.
  const tags = Array.isArray(value)
    ? value.filter((tag): tag is string => typeof tag === 'string')
    : [];

  const addTags = (text: string) => {
    const next = [...tags];
    text.split(',').forEach(part => {
      const tag = applyCase(part.trim(), textCase);
      if (tag && !next.includes(tag)) next.push(tag);
    });
    onChange(next);
    setDraft('');
  };

  const removeTag = (index: number) => {
    onChange(tags.filter((_, i) => i !== index));
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      if (draft.trim()) {
        addTags(draft);
      } else if (event.key === 'Enter') {
        onSubmit();
      }
    } else if (event.key === 'Backspace' && !draft && tags.length > 0) {
      removeTag(tags.length - 1);
    }
  };

  return (
    <div className="w-full space-y-2">
      <Input
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => { if (draft.trim()) addTags(draft); }}
        placeholder="Type and press Enter to add"
        autoFocus
        className="text-center"
      />
      {tags.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {tags.map((tag, index) => (
            <span
              key={`${tag}-${index}`}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs"
            >
              {tag}
              <button
                type="button"
                aria-label={`Remove ${tag}`}
                className="text-muted-foreground hover:text-foreground"
                onClick={() => removeTag(index)}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
