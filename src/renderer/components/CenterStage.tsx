export function CenterStage({ text }: { text?: string }): JSX.Element {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4">
      <div className="size-10 animate-spin rounded-full border-3 border-muted border-t-primary" />
      {text && <p className="text-sm text-muted-foreground">{text}</p>}
    </div>
  );
}
