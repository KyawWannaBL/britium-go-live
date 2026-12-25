import { memo, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

/** Keep keystrokes local. Commit on blur, before a subsequent Save/Calculate click. */
export default memo(function BufferedDataEntryInput({value, onCommit, commitDelayMs, multiline = false, ...props}: {
  value: string | number; onCommit: (value: string) => void; multiline?: boolean; commitDelayMs?: number;
  className?: string; list?: string; type?: string; step?: string; min?: string; rows?: number; placeholder?: string; style?: CSSProperties; disabled?: boolean;
  "data-recipient-address-input"?: true;
}) {
  const [draft, setDraft] = useState(String(value ?? ''));
  const dirty = useRef(false);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  useEffect(() => {
    if (!commitDelayMs || !dirty.current) return;
    const timer = window.setTimeout(() => {
      if (!dirty.current) return;
      dirty.current = false;
      if (draft !== String(value ?? '')) commit.current(draft);
    }, commitDelayMs);
    return () => window.clearTimeout(timer);
  }, [commitDelayMs,draft,value]);
  useEffect(() => { if (!dirty.current) setDraft(String(value ?? '')); }, [value]);
  const shared = {
    ...props, value: draft,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      dirty.current = true;
      setDraft(event.target.value);
    },
    onBlur: () => {
      const changed = dirty.current;
      dirty.current = false;
      if (changed && draft !== String(value ?? '')) onCommit(draft);
    },
  };
  return multiline ? <textarea {...shared} className={`${props.className || ''} !bg-white !text-black placeholder:!text-slate-500`} style={{...props.style, backgroundColor: '#ffffff', color: '#000000', WebkitTextFillColor: '#000000', colorScheme: 'light'}}/> : <input {...shared}/>;
});
