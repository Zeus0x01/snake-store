'use client';

import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import type { PublicProduct } from '@/lib/product-types';

const FeedScene = dynamic(() => import('./FeedScene'), { ssr: false });

type FeedEvent = { index?: number; visible?: boolean; hero?: boolean };

class SceneBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('Feed scene failed', error);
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
      window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

export default function Feed3D({ products }: { products: PublicProduct[] }) {
  const [active, setActive] = useState(0);
  const [visible, setVisible] = useState(true);
  const [hero, setHero] = useState(true);
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [assetOk, setAssetOk] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [modelReady, setModelReady] = useState(false);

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
    const onFeed = (event: Event) => {
      const detail = (event as CustomEvent<FeedEvent>).detail;
      if (!detail) return;
      if (typeof detail.index === 'number') {
        setActive(Math.max(0, Math.min(products.length - 1, detail.index)));
      }
      if (typeof detail.visible === 'boolean') setVisible(detail.visible);
      if (typeof detail.hero === 'boolean') setHero(detail.hero);
    };
    window.addEventListener('snake:feed', onFeed);
    return () => window.removeEventListener('snake:feed', onFeed);
  }, [products.length]);

  const showScene = webgl === true && assetOk && !sceneFailed;

  useEffect(() => {
    const app = document.querySelector('.app');
    if (!app) return;
    const state = sceneFailed || webgl === false ? 'off' : showScene && modelReady ? 'on' : 'loading';
    app.setAttribute('data-feed-3d', state);
    return () => app.removeAttribute('data-feed-3d');
  }, [showScene, modelReady, sceneFailed, webgl]);

  const onReady = useCallback(() => setModelReady(true), []);
  const onError = useCallback(() => setSceneFailed(true), []);

  const product = products[active] ?? products[0];
  if (!product) return null;

  const goTo = (index: number) => {
    const slide = document.getElementById('slides')?.children[index] as HTMLElement | undefined;
    slide?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <>
      <div
        className="feed-3d"
        data-visible={visible ? 'true' : 'false'}
        data-ready={modelReady ? 'true' : 'false'}
        data-testid="feed-3d"
        aria-hidden="true"
      >
        <div className="feed-3d-halo" />
        {showScene && (
          <div className="feed-3d-canvas">
            <SceneBoundary onError={onError}>
              <FeedScene
                activeIndex={active}
                visible={visible}
                hero={hero}
                onReady={onReady}
                onError={onError}
              />
            </SceneBoundary>
          </div>
        )}
      </div>

      <div
        className="feed-progress"
        data-visible={visible && !hero ? 'true' : 'false'}
        data-testid="feed-progress"
        aria-hidden={!visible || hero}
      >
        <span className="feed-progress-count">
          {pad(active + 1)} / {pad(products.length)}
        </span>
        <div className="feed-progress-bars">
          {products.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={index === active ? 'active' : ''}
              onClick={() => goTo(index)}
              aria-label={`${item.name} — قطعة ${index + 1}`}
              aria-current={index === active ? 'true' : undefined}
            />
          ))}
        </div>
        <span className="feed-progress-label">{showScene && modelReady ? '3D TEST' : 'FEED'}</span>
      </div>
    </>
  );
}
