import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function FloatingActionFooter({
  onBack,
  children,
}: {
  onBack?: () => void;
  children?: ReactNode;
}): JSX.Element {
  return (
    <footer
      data-floating-actions
      className={`fixed bottom-5 left-[284px] right-5 z-20 flex items-center rounded-lg border border-border bg-card/95 px-4 py-1.5 shadow-lg backdrop-blur-sm ${onBack ? 'justify-between' : 'justify-end'}`}
      aria-label="Page actions"
    >
      {onBack && (
        <Button type="button" variant="outline" onClick={onBack}>
          <ArrowLeft size={16} />
          Back
        </Button>
      )}
      {children}
    </footer>
  );
}
