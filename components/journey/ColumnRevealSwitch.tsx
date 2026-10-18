'use client';

import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export default function ColumnRevealSwitch({ label, checked, disabled, busy, descriptionId, onChange }: {
  label: string;
  checked: boolean;
  disabled: boolean;
  busy: boolean;
  descriptionId: string;
  onChange: (enabled: boolean) => void;
}) {
  const reducedMotion = useReducedMotion();
  const [showHint, setShowHint] = useState(false);
  const hintId = `${descriptionId}-hint`;
  return <span className="relative inline-flex shrink-0" onMouseEnter={() => setShowHint(true)} onMouseLeave={() => setShowHint(false)}>
    <button
    type="button"
    role="switch"
    aria-label={label}
    aria-checked={checked}
    aria-describedby={`${descriptionId}${showHint ? ` ${hintId}` : ''}`}
    aria-busy={busy}
    disabled={disabled}
    onFocus={() => setShowHint(true)}
    onBlur={() => setShowHint(false)}
    onKeyDown={event => { if (event.key === 'Escape') setShowHint(false); }}
    onClick={() => onChange(!checked)}
    className="column-reveal-switch inline-flex min-h-11 min-w-12 shrink-0 items-center justify-center rounded-full disabled:cursor-wait disabled:opacity-60"
  >
    <span aria-hidden="true" className={`relative block h-7 w-12 rounded-full border border-black/10 shadow-inner transition-colors duration-150 ${checked ? 'bg-emerald-500' : 'bg-slate-300'}`}>
      <motion.span
        initial={false}
        animate={{ x: checked ? 20 : 0 }}
        transition={reducedMotion ? { duration: 0 } : { type: 'spring', duration: 0.3, bounce: 0 }}
        className="absolute left-0.5 top-0.5 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-white shadow-[0_1px_3px_rgba(15,23,42,0.22)]"
      >
        {busy && <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />}
      </motion.span>
    </span>
    </button>
    <AnimatePresence initial={false}>
      {showHint && <motion.span
        id={hintId}
        role="tooltip"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.15 }}
        className="absolute right-0 top-full z-30 w-60 max-w-[calc(100vw-3rem)] pt-1.5 text-left"
      >
        <span className="block rounded-xl bg-slate-900 px-3 py-2.5 text-xs leading-5 text-white shadow-lg">
          <span className="block font-semibold">{label}</span>
          <span className="block text-slate-200">{checked ? 'Turning off makes new cards private. Revealed cards stay visible.' : 'Turn on to reveal cards and share new submissions.'}</span>
        </span>
      </motion.span>}
    </AnimatePresence>
  </span>;
}
