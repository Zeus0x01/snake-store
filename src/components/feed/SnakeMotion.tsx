'use client';

import { useEffect } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

export default function SnakeMotion() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    gsap.registerPlugin(ScrollTrigger);

    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.hero-word span',
        { y: 46, opacity: 0, rotate: 4 },
        { y: 0, opacity: 1, rotate: 0, duration: 0.9, ease: 'power3.out', stagger: 0.07, delay: 1.15 },
      );
      gsap.fromTo(
        '.hero-card',
        { y: 28, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.9, ease: 'power3.out', delay: 1.45 },
      );
      gsap.fromTo(
        '.hero-top > *',
        { y: -12, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.7, ease: 'power2.out', stagger: 0.08, delay: 1.25 },
      );

      gsap.utils.toArray<HTMLElement>('[data-reveal]').forEach((el) => {
        gsap.fromTo(
          el,
          { y: 36, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.85,
            ease: 'power3.out',
            scrollTrigger: { trigger: el, scroller: '#scroller', start: 'top 88%', once: true },
          },
        );
      });
    });

    const onFeed = (event: Event) => {
      const detail = (event as CustomEvent<{ index?: number; visible?: boolean }>).detail;
      if (!detail || detail.visible === false || typeof detail.index !== 'number') return;
      const slide = document.querySelectorAll('.slide')[detail.index];
      const items = slide?.querySelectorAll('.slide-info > *');
      if (items && items.length) {
        gsap.fromTo(
          items,
          { y: 26, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.7, ease: 'power3.out', stagger: 0.07, overwrite: 'auto', clearProps: 'transform' },
        );
      }
    };
    window.addEventListener('snake:feed', onFeed);

    return () => {
      ctx.revert();
      window.removeEventListener('snake:feed', onFeed);
    };
  }, []);

  return null;
}
