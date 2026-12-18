import * as RadixDialog from '@radix-ui/react-dialog';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { actions, useStore } from '../state/store.ts';

/* One icon family: 20 px grid, 1.6 px round strokes, currentColor. */
const ICONS = {
  play: <path d="M6.5 4.2v11.6L16 10z" fill="currentColor" />,
  pause: <path d="M7 4.5v11M13 4.5v11" strokeWidth="2.6" />,
  batch: <><path d="M5 5v10l6-5z" /><path d="M14.5 5v10" /></>,
  epoch: <><path d="M3.5 5v10L9 10zM9 5v10l5.5-5z" /><path d="M16.8 5v10" /></>,
  reset: <><path d="M4.5 10a5.7 5.7 0 1 0 2-4.3" /><path d="M6.9 2.7 6.2 6l3.3.5" /></>,
  share: <><path d="M8.3 11.7a3 3 0 0 0 4.3 0l3-3a3 3 0 0 0-4.3-4.3l-.8.8" /><path d="M11.7 8.3a3 3 0 0 0-4.3 0l-3 3a3 3 0 0 0 4.3 4.3l.8-.8" /></>,
  runs: <><path d="M3 6.5 10 3l7 3.5L10 10z" /><path d="m3 10 7 3.5 7-3.5M3 13.5 10 17l7-3.5" /></>,
  labs: <><path d="M3.5 3.5h13v13h-13zM3.5 7.8h13M3.5 12.2h13M7.8 3.5v13M12.2 3.5v13" /></>,
  help: <><circle cx="10" cy="10" r="7" /><path d="M7.9 8a2.1 2.1 0 1 1 3 2c-.6.3-.9.7-.9 1.4M10 13.7v.1" /></>,
  theme: <><circle cx="10" cy="10" r="6.5" /><path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" /></>,
  menu: <path d="M3.5 6h13M3.5 10h13M3.5 14h13" />,
  setup: <><path d="M3 6h6M13 6h4M3 14h3M10 14h7" /><circle cx="11" cy="6" r="2" /><circle cx="8" cy="14" r="2" /></>,
  plus: <path d="M10 4.5v11M4.5 10h11" />,
  minus: <path d="M4.5 10h11" />,
  fit: <path d="M4 7.5V4h3.5M12.5 4H16v3.5M16 12.5V16h-3.5M7.5 16H4v-3.5" />,
  dice: <><rect x="3.5" y="3.5" width="13" height="13" rx="2.5" /><path d="M7 7v.1M13 7v.1M10 10v.1M7 13v.1M13 13v.1" strokeWidth="2.2" /></>,
  close: <path d="m5 5 10 10M15 5 5 15" />,
  previous: <path d="m12 4.5-5.5 5.5 5.5 5.5" />,
  next: <path d="m8 4.5 5.5 5.5L8 15.5" />,
  pin: <path d="M7 3.5h6l-.7 5 2.2 2.5h-9l2.2-2.5zM10 11v6" />,
  download: <path d="M10 3.5v9M6.5 9l3.5 3.5L13.5 9M4 16.5h12" />,
  upload: <path d="M10 13V4M6.5 7.5 10 4l3.5 3.5M4 16.5h12" />,
  trash: <path d="M4 5.5h12M8 5.5v-2h4v2M5.5 5.5l.7 11h7.6l.7-11M8.5 8.5v5M11.5 8.5v5" />,
  flask: <><path d="M8 3.5v4.6L4.2 15a1.2 1.2 0 0 0 1 1.7h9.6a1.2 1.2 0 0 0 1-1.7L12 8.1V3.5M6.8 3.5h6.4M6 12.5h8" /></>,
  replay: <><path d="M3.8 10a6.2 6.2 0 1 0 2.1-4.7L3.8 7.2M3.8 3.6v3.6h3.6" /><path d="M8.6 7.6v4.8l3.8-2.4z" fill="currentColor" stroke="none" /></>,
  down: <path d="m5.5 8 4.5 4.5L14.5 8" />,
  check: <path d="m4 10.5 4 4 8-9" />,
  alert: <><path d="M10 3.5 17.5 16.5h-15zM10 8.5v3.5M10 14.2v.1" /></>,
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: IconName;
  look?: 'primary' | 'plain' | 'quiet' | 'danger';
  /** Why the button is unavailable. Shown on hover and read by screen readers. */
  why?: string | undefined;
}

/**
 * Unavailable buttons use aria-disabled, not the native attribute. They keep
 * keyboard focus when they switch off mid-use and can still explain themselves.
 */
export function Button({ icon, look = 'plain', why, children, className = '', disabled = false, onClick, title, ...rest }: ButtonProps) {
  return (
    <button {...rest} type="button" className={`button ${look} ${children ? '' : 'square'} ${className}`}
      aria-disabled={disabled} aria-description={disabled ? why : undefined} title={disabled ? why : title}
      onClick={(e) => { if (!disabled) onClick?.(e); }}>
      {icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
    </button>
  );
}

/** Radio group drawn as one connected control. */
export function Segmented<T extends string>({ label, value, options, onChange, compact = false }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void; compact?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className={`segmented ${compact ? 'compact' : ''}`}>
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span className="check-box"><Icon name="check" size={13} /></span>
      <span>{children}</span>
    </label>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="field row">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

export interface Scale { readonly toSlider: (x: number) => number; readonly fromSlider: (s: number) => number; readonly max: number; readonly step: number; readonly min: number }

export function linearScale(limits: { min: number; max: number; step: number }): Scale {
  const digits = (String(limits.step).split('.')[1] ?? '').length;
  return { min: limits.min, max: limits.max, step: limits.step, toSlider: (x) => x, fromSlider: (s) => Number(s.toFixed(digits)) };
}

/** Even spacing per factor of ten, rounded to two significant digits. A zero minimum gets its own stop. */
export function logScale(limits: { min: number; max: number }, floor = limits.min): Scale {
  const zero = limits.min === 0;
  const span = Math.log(limits.max / floor);
  return {
    min: 0, max: 200, step: 1,
    toSlider: (x) => (zero && x < floor ? 0 : Math.round((Math.log(x / floor) / span) * 200)),
    fromSlider: (s) => (zero && s === 0 ? 0 : Math.min(limits.max, Number((floor * Math.exp((s / 200) * span)).toPrecision(2)))),
  };
}

/**
 * A slider and a number field for one value. Dragging previews; the change is
 * committed on release so a drag never fires dozens of runs.
 */
export function NumberField({ label, hint, value, limits, scale, integer = false, percentage = false, slider = true, onCommit }: {
  label: string; hint?: string; value: number; limits: { min: number; max: number }; scale: Scale;
  integer?: boolean; percentage?: boolean; slider?: boolean; onCommit: (value: number) => void;
}) {
  const id = useId();
  const [drag, setDrag] = useState<number | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const range = useRef<HTMLInputElement>(null);
  const factor = percentage ? 100 : 1;
  const show = (x: number) => String(Number((x * factor).toPrecision(6)));
  const lo = limits.min * factor;
  const hi = limits.max * factor;

  // React's onChange is the DOM `input` event. The DOM `change` event marks release.
  useEffect(() => {
    const node = range.current;
    if (!node) return;
    const commit = () => {
      const next = scale.fromSlider(Number(node.value));
      setDrag(null);
      setError(null);
      setText(null);
      onCommit(next);
    };
    node.addEventListener('change', commit);
    return () => node.removeEventListener('change', commit);
  });

  const commitText = () => {
    if (text === null) return;
    const next = text.trim() === '' ? Number.NaN : Number(text);
    if (!Number.isFinite(next)) return setError(`Enter a number from ${lo} to ${hi}`);
    if (next < lo || next > hi) return setError(`Use a value from ${lo} to ${hi}`);
    if (integer && !Number.isInteger(next)) return setError('Use a whole number');
    setError(null);
    setText(null);
    onCommit(next / factor);
  };

  const shown = drag ?? value;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className="number">
        <input id={id} type="text" inputMode={integer ? 'numeric' : 'decimal'} autoComplete="off" spellCheck={false}
          value={text ?? show(shown)} aria-invalid={error !== null} aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          onChange={(e) => setText(e.target.value)} onBlur={commitText}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // A commit can open a dialog, and this same key press would then activate its first button.
              e.preventDefault();
              commitText();
            }
            if (e.key === 'Escape' && text !== null) {
              e.stopPropagation();
              setText(null);
              setError(null);
            }
          }} />
        {percentage && <span aria-hidden="true">%</span>}
      </span>
      {slider && <input ref={range} type="range" aria-label={`${label} slider`} aria-valuetext={show(shown) + (percentage ? '%' : '')}
        min={scale.min} max={scale.max} step={scale.step} value={scale.toSlider(shown)}
        style={{ '--fill': `${((scale.toSlider(shown) - scale.min) / (scale.max - scale.min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => setDrag(scale.fromSlider(Number(e.target.value)))} />}
      {hint && <p className="note" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

/**
 * A button that opens a small panel right under it. The page stays usable, so
 * the effect of a setting is visible while the panel is open.
 */
export function Popover({ label, value, picture, children }: { label: string; value: string; picture?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const target = e.target as Element;
      // Dialogs and messages opened from the panel are still part of using it.
      if (!root.current?.contains(target) && !target.closest?.('[role="dialog"], .scrim, .toaster')) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  return (
    <div className="popover" ref={root} onKeyDown={(e) => {
      if (e.key !== 'Escape' || !open || e.defaultPrevented) return;
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }}>
      <button type="button" ref={trigger} className="chip" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {picture}
        <span className="chip-text"><span className="chip-label">{label}</span><span className="chip-value">{value}</span></span>
        <Icon name="down" size={14} />
      </button>
      {open && <div className="popover-panel" id={id} role="region" aria-label={`${label} settings`}>{children}</div>}
    </div>
  );
}

/** Modal built on Radix for focus trapping, Escape and focus return. */
/** The page control that led to the open dialogs, for when the direct opener is gone. */
let lastOutside: HTMLElement | null = null;

export function Modal({ open, onClose, title, description, children, kind = 'center', wide = false }: {
  open: boolean; onClose: () => void; title: string; description?: ReactNode; children: ReactNode;
  kind?: 'center' | 'side' | 'sheet'; wide?: boolean;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="scrim" />
        <RadixDialog.Content className={`modal ${kind} ${wide ? 'wide' : ''}`} {...(description ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement;
            if (!opener.current.closest('[role="dialog"]')) lastOutside = opener.current;
          }}
          onCloseAutoFocus={(e) => {
            // Radix returns focus only to its own trigger, and these dialogs open from many places.
            e.preventDefault();
            [opener.current, lastOutside, document.getElementById('main')].find((n) => n?.isConnected && n !== document.body)?.focus({ preventScroll: true });
          }}
          onInteractOutside={(e) => {
            // Messages float above dialogs and stay usable.
            if ((e.detail.originalEvent.target as Element).closest('.toast')) e.preventDefault();
          }}>
          <header className="modal-head">
            <RadixDialog.Title>{title}</RadixDialog.Title>
            <RadixDialog.Close asChild><Button look="quiet" icon="close" aria-label={`Close ${title}`} /></RadixDialog.Close>
          </header>
          <div className="modal-body">
            {description && <RadixDialog.Description className="prose">{description}</RadixDialog.Description>}
            {children}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

const TOAST_MS = { info: 6000, action: 12000 };

export function Toaster() {
  const toast = useStore((s) => s.toast);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!toast || held || toast.tone === 'error') return;
    const timer = setTimeout(() => actions.set({ toast: null }), toast.action ? TOAST_MS.action : TOAST_MS.info);
    return () => clearTimeout(timer);
  }, [toast, held]);
  return (
    <div className="toaster" role="region" aria-label="Messages">
      <div role={toast?.tone === 'error' ? 'alert' : 'status'} aria-live={toast?.tone === 'error' ? 'assertive' : 'polite'}>
        {toast && (
          <div key={toast.id} className={`toast ${toast.tone}`} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
            {toast.tone === 'error' && <Icon name="alert" />}
            <p>{toast.text}</p>
            {toast.action && (
              <Button look="quiet" onClick={() => {
                actions.set({ toast: null });
                toast.action!.run();
              }}>{toast.action.label}</Button>
            )}
            <Button look="quiet" icon="close" aria-label="Dismiss message" onClick={() => actions.set({ toast: null })} />
          </div>
        )}
      </div>
    </div>
  );
}

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Content-box size of an element, updated as it resizes. */
export function useSize<T extends Element>(): [React.RefCallback<T>, { width: number; height: number }] {
  const [node, setNode] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setSize({ width, height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, size];
}
