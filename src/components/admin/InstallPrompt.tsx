'use client';

import { useEffect, useState } from 'react';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

const DISMISS_KEY = 'snake-install-dismissed-at';
const DISMISS_DAYS = 7;

function isStandalone() {
  if (typeof window === 'undefined') return true;
  const displayMode = window.matchMedia?.('(display-mode: standalone)')?.matches;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(displayMode || iosStandalone);
}

function isIosDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/i.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

function recentlyDismissed() {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

/**
 * In-app install prompt. On Android/Chrome uses the native beforeinstallprompt event;
 * on iOS Safari shows the Share -> Add to Home Screen instructions.
 */
export default function InstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [ios, setIos] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
      setIos(false);
      setVisible(true);
    };
    const onInstalled = () => {
      setVisible(false);
      setPromptEvent(null);
      setMessage('تم تثبيت تطبيق SNAKE Admin بنجاح.');
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);

    let showIosTimer: ReturnType<typeof setTimeout> | null = null;
    if (isIosDevice()) {
      setIos(true);
      showIosTimer = setTimeout(() => setVisible(true), 900);
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      if (showIosTimer) clearTimeout(showIosTimer);
    };
  }, []);

  async function install() {
    if (!promptEvent) return;
    setBusy(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        setVisible(false);
        setMessage('تم بدء تثبيت التطبيق.');
      } else {
        dismiss();
      }
    } catch {
      // ignore prompt errors; the browser menu remains available
    } finally {
      setBusy(false);
      setPromptEvent(null);
    }
  }

  function dismiss() {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
  }

  if (!visible && !message) return null;

  if (message) {
    return (
      <div className="ad-install-banner ad-install-banner--done" role="status" data-install-banner>
        <span style={{ flex: 1 }}>📱 {message}</span>
        <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={() => setMessage('')}>إخفاء</button>
      </div>
    );
  }

  return (
    <div className="ad-install-banner" data-install-banner role="region" aria-label="تثبيت تطبيق SNAKE Admin">
      <div className="ad-install-text">
        <b>ثبّت تطبيق SNAKE Admin على جهازك</b>
        <span>
          {ios
            ? 'من Safari اضغط زر المشاركة (⬆) ثم «إضافة إلى الشاشة الرئيسية» للتشغيل كتطبيق مستقل.'
            : 'وصول أسرع بنافذة مستقلة، أيقونة SNAKE، وتجربة مخصصة للموبايل.'}
        </span>
      </div>
      {!ios && promptEvent && (
        <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={install} disabled={busy} data-install-action>
          {busy ? 'جاري التثبيت…' : 'تثبيت التطبيق'}
        </button>
      )}
      <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={dismiss}>لاحقًا</button>
    </div>
  );
}
