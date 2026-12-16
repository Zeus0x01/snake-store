'use client';

import { useEffect } from 'react';

export default function ConfirmDialog({
  title,
  message,
  confirmLabel = 'تأكيد الحذف',
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) onCancel();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  return (
    <div
      className="ap-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="ap-modal ap-confirm" role="dialog" aria-modal="true" aria-label={title}>
        <div className="ap-modal-head">
          <h2>{title}</h2>
        </div>
        <div className="ap-modal-body">
          <p className="ap-confirm-message">{message}</p>
        </div>
        <div className="ap-modal-foot">
          <button className="st-btn st-btn--ghost st-btn--sm ap-confirm-cancel" type="button" onClick={onCancel} disabled={busy}>
            إلغاء
          </button>
          <button
            className="st-btn st-btn--danger st-btn--sm ap-confirm-danger"
            type="button"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'جاري التنفيذ…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
