'use client';
// Words that can be changed where they appear. The text is set only when it differs, so the cursor stays put.
import { useEffect, useRef } from 'react';

export default function Editable({ as: Tag, value, label, onChange, className }: {
  as: 'h1' | 'h2' | 'p';
  value: string;
  label: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.textContent !== value) ref.current.textContent = value;
  }, [value]);
  // The heading or paragraph stays as it is; a box inside it takes the typing, so screen readers hear both.
  return (
    <Tag className={className}>
      <span
        ref={ref}
        className="staff-editable"
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        role="textbox"
        aria-label={label}
        aria-multiline={Tag === 'p'}
        onInput={(e) => onChange(e.currentTarget.textContent ?? '')}
      />
    </Tag>
  );
}
