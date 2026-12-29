import { LoggerTable } from '../LoggerTable';
import type { WireQuestionDetails } from '../../../shared/ipc-types';

/** Context of a question (e.g. the objects a confirmation deletes), in a box that scrolls on its own. */
export function QuestionDetails({ details }: { details: WireQuestionDetails }): JSX.Element {
  return (
    <div className="flex w-full min-w-0 shrink-0 flex-col gap-2 text-left">
      {details.title && (
        <p className="text-sm font-medium text-muted-foreground">{details.title}</p>
      )}
      {details.text && (
        <div className="max-h-[200px] overflow-auto overscroll-contain rounded-md border border-border bg-card/80 px-3 py-2 shadow-sm md:max-h-[260px]">
          <pre className="whitespace-pre font-mono text-xs leading-relaxed text-muted-foreground">{details.text}</pre>
        </div>
      )}
      {details.table && (
        <LoggerTable header={details.table.header} data={details.table.data} className="max-h-[200px] md:max-h-[260px]" />
      )}
    </div>
  );
}
