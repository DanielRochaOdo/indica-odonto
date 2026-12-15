import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** The browser handles focus and background isolation without walking the indicator grid. */
export function NativeDialog({ title, description, children, onClose, busy = false, className }: {
  title: ReactNode;
  description: ReactNode;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  className?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  return createPortal(<dialog
    ref={ref}
    role="dialog"
    aria-modal="true"
    aria-labelledby={`${id}-title`}
    aria-describedby={`${id}-description`}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    onClick={(event) => {
      if (busy || event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }}
    className={cn("fixed inset-0 m-auto h-fit max-h-[96dvh] w-[calc(100vw-2rem)] max-w-xl flex-col gap-4 overflow-y-auto rounded-lg border bg-background p-6 text-foreground shadow-lg outline-none backdrop:bg-black/80 open:flex", className)}
  >
    <header className="shrink-0 space-y-1.5 pr-8">
      <h2 id={`${id}-title`} className="text-lg font-semibold leading-none tracking-tight">{title}</h2>
      <p id={`${id}-description`} className="text-sm text-muted-foreground">{description}</p>
    </header>
    {children}
    <button type="button" aria-label="Fechar" disabled={busy} onClick={onClose} className="absolute right-4 top-4 rounded-sm opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none">
      <X className="h-4 w-4" />
    </button>
  </dialog>, document.body);
}
