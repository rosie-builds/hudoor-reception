import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Icon, type IconName } from './Icon';
import { printPage } from '../lib/api';

/* ------------------------------- toasts ------------------------------- */

type Toast = { id: number; text: string; tone: 'ok' | 'error' };
const ToastCtx = createContext<{ push: (text: string, tone?: 'ok' | 'error') => void }>({ push: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, text, tone }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 3200);
  }, []);
  const value = useMemo(() => ({ push }), [push]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toast-wrap">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.tone === 'error' ? 'error' : ''}`}>
            <Icon name={t.tone === 'error' ? 'close' : 'check'} size={15} />
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

/* -------------------------------- card -------------------------------- */

export function Card({
  title,
  sub,
  action,
  children,
  flush,
  className = '',
  id,
}: {
  title?: string;
  sub?: string;
  action?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  className?: string;
  id?: string;
}) {
  return (
    <section className={`card ${flush ? 'flush' : ''} ${className}`} id={id}>
      {title && (
        <header className="card-head" style={flush ? { padding: '16px 20px 0' } : undefined}>
          <div>
            <h2>{title}</h2>
            {sub && <div className="card-sub">{sub}</div>}
          </div>
          {action && <div className="spacer">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/* ------------------------------- modal -------------------------------- */

export function Modal({
  title,
  sub,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  sub?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()} data-testid="modal-overlay">
      <div className="modal" style={wide ? { width: 'min(760px, 100%)' } : undefined} role="dialog" aria-modal="true">
        <header className="modal-head">
          <div>
            <h3>{title}</h3>
            {sub && <div className="modal-sub">{sub}</div>}
          </div>
          <div className="spacer" style={{ marginInlineStart: 'auto' }}>
            <button className="btn btn-quiet btn-sm" onClick={onClose} aria-label="إغلاق">
              <Icon name="close" size={16} />
            </button>
          </div>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* -------------------------------- field ------------------------------- */

export function Field({ label, children, span }: { label: string; children: ReactNode; span?: boolean }) {
  return (
    <div className={`field ${span ? 'span-2' : ''}`}>
      <label>{label}</label>
      {children}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          className={value === o.value ? 'active' : ''}
          onClick={() => onChange(o.value)}
          data-testid={`seg-${o.value}`}
        >
          {o.label}
          {typeof o.count === 'number' && <span className="num" style={{ opacity: 0.55 }}> ({o.count})</span>}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, hint }: { icon: IconName; title: string; hint?: string }) {
  return (
    <div className="empty">
      <Icon name={icon} size={30} />
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
    </div>
  );
}

export function Loading({ label = 'بنجهّز الشاشة…' }: { label?: string }) {
  return <div className="skeleton">{label}</div>;
}

/* ------------------------------- QR code ------------------------------ */

export function Qr({ text, size = 132 }: { text: string; size?: number }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let alive = true;
    QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' })
      .then((out) => {
        if (alive) setSvg(out);
      })
      .catch(() => setSvg(''));
    return () => {
      alive = false;
    };
  }, [text]);
  return (
    <div className="qr" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />
  );
}

/* ----------------------------- print sheet ---------------------------- */

/**
 * Shows a paper preview of something printable (a visitor badge, a
 * pre-registration card) and prints exactly that sheet: everything else in the
 * window is hidden while `body.printing` is set.
 */
export function PrintDialog({
  title,
  sub,
  onClose,
  children,
  testId,
}: {
  title: string;
  sub?: string;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}) {
  const [busy, setBusy] = useState(false);
  const doPrint = async () => {
    setBusy(true);
    document.body.classList.add('printing');
    try {
      await printPage();
    } finally {
      setTimeout(() => {
        document.body.classList.remove('printing');
        setBusy(false);
      }, 1200);
    }
  };
  return (
    <>
      <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()} data-testid="modal-overlay">
        <div className="modal print-modal" role="dialog" aria-modal="true" data-testid={testId}>
          <header className="modal-head">
            <div>
              <h3>{title}</h3>
              {sub && <div className="modal-sub">{sub}</div>}
            </div>
            <div className="spacer" style={{ marginInlineStart: 'auto' }}>
              <button className="btn btn-quiet btn-sm" onClick={onClose} aria-label="إغلاق">
                <Icon name="close" size={16} />
              </button>
            </div>
          </header>
          <div className="modal-body print-preview">{children}</div>
          <div className="modal-foot">
            <button className="btn btn-primary" onClick={() => void doPrint()} disabled={busy} data-testid="print-now">
              <Icon name="print" size={16} />
              {busy ? 'بيطبع…' : 'طباعة'}
            </button>
            <button className="btn" onClick={onClose}>
              إغلاق
            </button>
          </div>
        </div>
      </div>
      {createPortal(<div className="print-area">{children}</div>, document.body)}
    </>
  );
}
