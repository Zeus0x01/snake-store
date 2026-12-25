'use client';

import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import { egp } from '@/lib/money';
import type { PublicProduct } from '@/lib/product-types';

type View = '3d' | 'photo';
type Tint = 'source' | 'black';
type Report = { megabytes: number; triangles: number; textures: number };

const ViperScene = dynamic(() => import('./ViperScene'), { ssr: false });

class SceneBoundary extends Component<
  { children: ReactNode; onError: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('VIPER scene failed', error);
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function hasWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

export default function ViperLab({ product }: { product: PublicProduct }) {
  const [view, setView] = useState<View>('3d');
  const [tint, setTint] = useState<Tint>('source');
  const [autoRotate, setAutoRotate] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);
  const [report, setReport] = useState<Report | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [assetOk, setAssetOk] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [modelReady, setModelReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/models/viper-report.json')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: Report | null) => {
        if (!cancelled && data) setReport(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setWebgl(hasWebGL());
  }, []);

  useEffect(() => {
    if (webgl === false) setSceneFailed(true);
  }, [webgl]);

  useEffect(() => {
    if (webgl !== true) return;
    let cancelled = false;

    fetch('/models/viper.glb', { cache: 'force-cache' })
      .then((response) => {
        if (!response.ok) throw new Error(`GLB ${response.status}`);
        if (!cancelled) setAssetOk(true);
      })
      .catch(() => {
        if (!cancelled) setSceneFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [webgl]);

  useEffect(() => {
    if (sceneFailed) setView('photo');
  }, [sceneFailed]);

  const onReady = useCallback(() => setModelReady(true), []);
  const onError = useCallback(() => setSceneFailed(true), []);
  const onFps = useCallback((value: number) => setFps(value), []);
  const showScene = webgl === true && assetOk && !sceneFailed;

  return (
    <div
      className="st lab"
      data-testid="lab"
      data-view={view}
      data-tint={tint}
      data-model-ready={modelReady ? 'true' : 'false'}
    >
      <StoreHeader />

      <main id="main-content" className="lab-wrap">
        <header className="lab-intro">
          <p className="st-kicker">LAB / 01 — INTERNAL COMPARISON</p>
          <h1 className="lab-title">
            VIPER <span>3D</span>
          </h1>
          <p className="lab-lead">
            مقارنة داخلية بين نموذج CLO ثلاثي الأبعاد وصورة VIPER الحالية. جرّب تدوّر القطعة
            وتشوف الفرق قبل ما نقرر ندخّلها الهوم.
          </p>
          <span className="lab-sample">نموذج CLO تجريبي — مش تصميم VIPER النهائي</span>
        </header>

        <div className="lab-switch" role="group" aria-label="طريقة العرض">
          <button
            type="button"
            aria-pressed={view === '3d'}
            onClick={() => setView('3d')}
          >
            3D
          </button>
          <button
            type="button"
            data-testid="view-photo"
            aria-pressed={view === 'photo'}
            onClick={() => setView('photo')}
          >
            الصورة
          </button>
        </div>

        <div className="lab-controls" aria-label="تحكم الموديل">
          <button
            type="button"
            className="lab-control"
            data-testid="tint-toggle"
            aria-pressed={tint === 'black'}
            onClick={() => setTint((value) => (value === 'source' ? 'black' : 'source'))}
          >
            <span className={`lab-dot lab-dot--${tint}`} aria-hidden="true" />
            {tint === 'source' ? 'لون المصدر' : 'أسود VIPER'}
          </button>
          <button
            type="button"
            className="lab-control"
            data-testid="autorotate-toggle"
            aria-pressed={autoRotate}
            onClick={() => setAutoRotate((value) => !value)}
          >
            تدوير تلقائي
          </button>
          <button
            type="button"
            className="lab-control"
            data-testid="reset-view"
            onClick={() => setResetSignal((value) => value + 1)}
          >
            إعادة ضبط
          </button>
          <span className="lab-stats">
            <span data-testid="model-bytes">
              {report ? `${report.megabytes.toFixed(2)} MB` : '—'}
            </span>
            <span data-testid="model-tris">
              {report ? report.triangles.toLocaleString('en-US') : '—'} TRI
            </span>
            <span data-testid="fps">{fps ? `${fps} FPS` : '—'}</span>
          </span>
        </div>

        {sceneFailed && (
          <div className="lab-fallback" data-testid="lab-fallback" role="status">
            تعذّر تحميل الموديل ثلاثي الأبعاد. بنعرض صورة VIPER بدلًا منه.
          </div>
        )}

        <section className="lab-grid" aria-label="مقارنة VIPER">
          <div className="lab-panel lab-panel--3d" data-testid="view-3d">
            {!modelReady && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="lab-poster" src={product.images[0]} alt="" aria-hidden="true" />
                <div className="lab-poster-scrim" />
                <div className="lab-placeholder">
                  <span className="lab-chip">3D / CLO SAMPLE</span>
                  <span className="lab-placeholder-title">{product.name}</span>
                  <span className="lab-placeholder-note">
                    {sceneFailed
                      ? 'الموديل ثلاثي الأبعاد مش متاح'
                      : assetOk
                        ? 'بنجهز المشهد…'
                        : 'التجربة ثلاثية الأبعاد قيد التجهيز'}
                  </span>
                  {assetOk && !sceneFailed && <span className="lab-loader" aria-hidden="true" />}
                </div>
              </>
            )}

            {showScene && (
              <div className="lab-canvas">
                <SceneBoundary onError={onError}>
                  <ViperScene
                    tint={tint}
                    autoRotate={autoRotate}
                    onReady={onReady}
                    onError={onError}
                    onFps={onFps}
                    resetSignal={resetSignal}
                  />
                </SceneBoundary>
              </div>
            )}

            <span className="lab-panel-tag">MODEL / 01</span>
          </div>

          <div className="lab-panel lab-panel--photo" data-testid="photo-panel">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="lab-photo"
              src={product.images[0]}
              alt={`${product.name} — الصورة الحالية`}
            />
            <div className="lab-photo-info">
              <span className="lab-chip lab-chip--dark">الصورة الحالية</span>
              <h2>
                {product.name} <em>{product.nameAr}</em>
              </h2>
              <span className="lab-photo-price">{egp(product.price)}</span>
            </div>
          </div>
        </section>

        <div className="lab-meta">
          <span>
            <b>{product.code}</b> · {product.sizeLabel}
          </span>
          <span>{egp(product.price)}</span>
          <Link className="st-link" href={`/product/${product.slug}`}>
            روح لصفحة VIPER
          </Link>
        </div>
      </main>
    </div>
  );
}
