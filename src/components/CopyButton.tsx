'use client';

import { useState } from 'react';

export default function CopyButton({ value, label = 'نسخ' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API can be unavailable in older browsers; the address stays selectable.
    }
  }

  return (
    <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={() => void copy()}>
      {copied ? 'تم النسخ' : label}
    </button>
  );
}
