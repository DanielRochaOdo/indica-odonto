import { useLayoutEffect, useRef, useState } from "react";

interface CellEditorProps {
  initialValue: string;
  label: string;
  onSave: (value: string) => void;
  onCancel: () => void;
}

export function CellEditor({ initialValue, label, onSave, onCancel }: CellEditorProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  }, []);

  const finish = (save: boolean) => {
    // Enter/Escape and blur can belong to the same interaction.
    if (finished.current) return;
    finished.current = true;
    if (save && value !== initialValue) onSave(value);
    else onCancel();
  };

  return (
    <input
      ref={inputRef}
      aria-label={label}
      className="absolute inset-x-1.5 top-1/2 w-[calc(100%-0.75rem)] min-w-0 -translate-y-1/2 rounded border border-ring bg-background px-1 text-right"
      size={1}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        finish(event.key === "Enter");
      }}
      onBlur={() => finish(true)}
    />
  );
}
