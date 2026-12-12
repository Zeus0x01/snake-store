import { addToCart } from '@/lib/cart-client';
import { SIZE_GUIDE } from '@/lib/size-guide';
import type { PublicProduct } from '@/lib/product-types';



const pad = (n: number) => String(n).padStart(2, '0');
const egp = (n: number) => n.toLocaleString('en-US') + ' EGP';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

export function init(PRODUCTS: PublicProduct[]) {
  const scroller = $('scroller');
  const slidesEl = $('slides');
  if (!scroller || !slidesEl) return;
  if (slidesEl.dataset.built === '1') return;
  slidesEl.dataset.built = '1';

  const bar = $('bar');
  const barName = $('barName');
  const barPrice = $('barPrice');
  const sizesEl = $('sizes');
  const cta = $('cta');
  const sizeGuide = $('sizeGuide');
  const sizeGuideTable = $('sizeGuideTable');
  const sizeGuideBtn = $('sizeGuideBtn');
  const sizeGuideClose = $('sizeGuideClose');
  const mfCta = $('mfCta');
  const toastEl = $('toast');
  const heroCta = $('heroCta');
  const heroStrip = document.querySelector<HTMLElement>('.hero-word-strip');

  if (!bar || !barName || !barPrice || !sizesEl || !cta) return;

  const state: { index: number; size: string | null; color: string } = { index: -1, size: null, color: '' };
  let feedKey = '';

  function emitFeed(index: number, visible: boolean, hero = false) {
    const key = `${index}|${visible ? 1 : 0}|${hero ? 1 : 0}`;
    if (key === feedKey) return;
    feedKey = key;
    window.dispatchEvent(new CustomEvent('snake:feed', { detail: { index, visible, hero } }));
  }

  function attachFeedDrag(el: HTMLElement) {
    let dragX = 0;
    let dragging = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragging = true;
      dragX = e.clientX;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - dragX;
      dragX = e.clientX;
      if (Math.abs(dx) > 0.4) {
        window.dispatchEvent(new CustomEvent('snake:spin', { detail: { dx } }));
      }
    });
    const stopDrag = () => {
      dragging = false;
    };
    el.addEventListener('pointerup', stopDrag);
    el.addEventListener('pointercancel', stopDrag);
    el.addEventListener('pointerleave', stopDrag);
  }

  const heroDrag = document.querySelector<HTMLElement>('[data-feed-drag-hero]');
  if (heroDrag) attachFeedDrag(heroDrag);

  /* ---------------- marquee ---------------- */
  const marqueeTrack = $('marqueeTrack');
  if (marqueeTrack) {
    const unit = 'SNAKE ✕ DROP 01';
    const perHalf = Math.max(6, Math.ceil((window.innerWidth * 1.05) / 205));
    const chunk = Array.from({ length: perHalf }, () => `<span>${unit}</span>`).join('');
    marqueeTrack.innerHTML = `<div class="marquee-half">${chunk}</div><div class="marquee-half">${chunk}</div>`;
  }

  /* ---------------- countdown ---------------- */
  const countdownEl = $('heroCountdown');
  const dropEnd = new Date('2026-12-14T20:00:00').getTime();
  function updateCountdown() {
    if (!countdownEl) return;
    const diff = dropEnd - Date.now();
    if (diff <= 0) {
      countdownEl.textContent = 'LIVE NOW';
      return;
    }
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    countdownEl.textContent = `${pad(d)}D ${pad(h)}H ${pad(m)}M ${pad(s)}S`;
  }
  updateCountdown();
  setInterval(updateCountdown, 1000);

  /* ---------------- hero ---------------- */
  heroCta?.addEventListener('click', () => {
    const first = slidesEl.firstElementChild;
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  /* ---------------- product slides ---------------- */
  PRODUCTS.forEach((p, i) => {
    const slide = document.createElement('section');
    slide.className = 'slide' + (i % 2 === 1 ? ' flip' : '');
    slide.dataset.id = p.id;
    slide.style.setProperty('--accent', p.accent);
    const lum =
      (parseInt(p.accent.slice(1, 3), 16) * 0.2126 +
        parseInt(p.accent.slice(3, 5), 16) * 0.7152 +
        parseInt(p.accent.slice(5, 7), 16) * 0.0722) /
      255;
    slide.style.setProperty('--accent-stroke', lum > 0.7 || lum < 0.12 ? '#8E8B84' : p.accent);

    const hasFrames = p.frames.length >= 4;
    const firstImage = hasFrames ? p.frames[0] : p.images[0];

    slide.innerHTML = `
      <div class="slide-head">
        <div class="slide-idx">${pad(i + 1)}</div>
        <div class="slide-meta">
          <div><b>${p.name}</b></div>
          <div class="${p.hot ? 'hot' : ''}">${p.badge}</div>
          <div>${p.code}</div>
        </div>
      </div>
      <div class="media reveal">
        <img class="spin ${hasFrames ? 'spin--cut' : 'spin--photo'}" src="${firstImage}" alt="${p.name} — ${p.sub}" draggable="false" loading="${i === 0 ? 'eager' : 'lazy'}" />
        <div class="feed-drag" data-feed-drag aria-hidden="true"></div>
        <div class="feed-drag-hint">DRAG · 3D</div>
        <div class="hint">${hasFrames ? 'DRAG TO ROTATE' : 'DETAIL / ZOOM'}</div>
      </div>
      <div class="slide-info reveal">
        <h2><a class="slide-link" href="/product/${p.slug}">${p.name}</a> <em>${p.nameAr}</em></h2>
        <p>${p.sub}</p>
        <div class="slide-colors"><span class="label">COLORS</span>${(p.variants || [])
          .map((c, ci) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-pressed="${ci === 0}" aria-label="لون ${c}"></button>`)
          .join('')}</div>
        <div class="slide-variants ${!p.variants.length ? 'hidden' : ''}">
          <span class="label">OTHER COLORS</span>
          <div class="variant-swatches">${(p.variants || [])
            .map((c, ci) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-pressed="${ci === 0}" aria-label="لون ${c}"></button>`)
            .join('')}</div>
        </div>
        <div class="slide-care">${p.care || ''}</div>
        <div class="ap-actions" style="margin-top:8px">
          <button class="share-btn" data-share type="button">SHARE</button>
          <button class="wish-btn" data-wish type="button" aria-label="أضف للمفضلة">♡</button>
        </div>
      </div>
    `;

    slidesEl.appendChild(slide);

    const img = slide.querySelector<HTMLImageElement>('.spin');
    const hint = slide.querySelector<HTMLElement>('.hint');

    if (img && hasFrames) {
      let frame = 0;
      let startX = 0;
      let startFrame = 0;
      let dragging = false;

      img.addEventListener('pointerdown', (e) => {
        dragging = true;
        startX = e.clientX;
        startFrame = frame;
        img.setPointerCapture(e.pointerId);
        hint?.classList.add('gone');
      });
      img.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const step = Math.round(dx / 14);
        let next = (startFrame - step) % p.frames.length;
        if (next < 0) next += p.frames.length;
        if (next !== frame) {
          frame = next;
          img.src = p.frames[frame];
        }
      });
      const end = () => {
        dragging = false;
      };
      img.addEventListener('pointerup', end);
      img.addEventListener('pointercancel', end);
      img.addEventListener('pointerleave', end);
      img.addEventListener('touchmove', (e) => {
        if (dragging) e.preventDefault();
      }, { passive: false });
    }

    const dragLayer = slide.querySelector<HTMLElement>('[data-feed-drag]');
    if (dragLayer) attachFeedDrag(dragLayer);

    slide.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        state.color = b.dataset.color || '';
        slide.querySelectorAll('[data-color]').forEach((x) => {
          x.setAttribute('aria-pressed', String((x as HTMLElement).dataset.color === state.color));
        });
        if (navigator.vibrate) navigator.vibrate(5);
      });
    });

    const shareB = slide.querySelector<HTMLButtonElement>('[data-share]');
    shareB?.addEventListener('click', () => shareProduct(p));

    const wishB = slide.querySelector<HTMLButtonElement>('[data-wish]');
    if (wishB) {
      if (getWish().includes(p.id)) {
        wishB.textContent = '♥';
        wishB.classList.add('liked');
      }
      wishB.addEventListener('click', () => {
        const now = toggleWish(p.id);
        wishB.textContent = now ? '♥' : '♡';
        wishB.classList.toggle('liked', now);
      });
    }
  });

  /* ---------------- active slide ---------------- */
  function select(i: number) {
    const previous = state.index;
    state.index = i;
    state.size = null;
    const p = PRODUCTS[i];
    if (!p) return;
    state.color = p.variants?.[0] || '';
    slidesEl!.children[i]?.querySelectorAll('[data-color]').forEach((x) => {
      x.setAttribute('aria-pressed', String((x as HTMLElement).dataset.color === state.color));
    });

    [...slidesEl!.children].forEach((el, index) => {
      el.classList.toggle('active', index === i);
    });
    emitFeed(i, true);
    if (previous >= 0 && previous !== i && navigator.vibrate) navigator.vibrate(5);

    barName!.textContent = `${p.name} / ${p.sizeLabel}`;
    barPrice!.textContent = egp(p.price);

    const guide = SIZE_GUIDE[p.sizeLabel] || {};
    const guideRows = p.sizes
      .map((s) => {
        const stock = p.stock[s] || 0;
        const val = guide[s] || '—';
        return `<tr><td>${s}</td><td>${val}</td><td class="${stock <= 0 ? 'sold' : ''}">${stock <= 0 ? 'SOLD' : stock}</td></tr>`;
      })
      .join('');
    if (sizeGuideTable) {
      sizeGuideTable.innerHTML = `<thead><tr><th>SIZE</th><th>CHEST×LEN</th><th>STOCK</th></tr></thead><tbody>${guideRows}</tbody>`;
    }

    sizesEl!.innerHTML = '';
    p.sizes.forEach((size) => {
      const stock = p.stock[size] || 0;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'size' + (stock <= 0 ? ' sold' : '') + (stock > 0 && stock <= 3 ? ' low-stock' : '');
      b.setAttribute('aria-pressed', 'false');
      if (stock <= 0) {
        b.disabled = true;
        b.innerHTML = `${size}<span class="stock">SOLD</span>`;
      } else {
        b.innerHTML = `${size}<span class="stock">${stock} left</span>`;
        b.addEventListener('click', () => {
          if (navigator.vibrate) navigator.vibrate(8);
          state.size = state.size === size ? null : size;
          [...sizesEl!.children].forEach((c) =>
            c.setAttribute('aria-pressed', String((c as HTMLElement).dataset.size === state.size))
          );
        });
      }
      b.dataset.size = size;
      sizesEl!.appendChild(b);
    });
  }

  const io = new IntersectionObserver(
    (entries) => {
      let bestIndex = -1;
      let bestRatio = 0;
      entries.forEach((entry) => {
        const i = [...slidesEl.children].indexOf(entry.target);
        if (i === -1) return;
        if (entry.isIntersecting) {
          window.dispatchEvent(new Event('snake:spin-reset'));
        }
        if (entry.intersectionRatio > bestRatio) {
          bestRatio = entry.intersectionRatio;
          bestIndex = i;
        }
      });
      if (bestIndex >= 0 && bestRatio >= 0.35 && state.index !== bestIndex) select(bestIndex);
    },
    { root: scroller, threshold: [0.35, 0.55] }
  );
  [...slidesEl.children].forEach((el) => io.observe(el));

  /* ---------------- slide dots ---------------- */
  const slideDotsEl = $('slideDots');
  PRODUCTS.forEach((p, i) => {
    if (!slideDotsEl) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', p.name);
    b.addEventListener('click', () => {
      const slide = slidesEl.children[i];
      if (slide) slide.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    slideDotsEl.appendChild(b);
  });
  const dotBtns = slideDotsEl ? [...slideDotsEl.children] : [];

  /* ---------------- back to top + sticky ---------------- */
  const backTop = $('backTop');
  backTop?.addEventListener('click', () => scroller.scrollTo({ top: 0, behavior: 'smooth' }));

  const stickyCta = $('stickyCta');
  const stickyCtaName = $('stickyCtaName');
  const stickyCtaPrice = $('stickyCtaPrice');
  const stickyCtaBtn = $('stickyCtaBtn');
  stickyCtaBtn?.addEventListener('click', () => order(PRODUCTS[state.index] || PRODUCTS[0]));

  /* ---------------- modals ---------------- */
  const quickView = $('quickView');
  const qvClose = $('qvClose');
  const qvBody = $('qvBody');
  const sizeQuiz = $('sizeQuiz');
  const sqClose = $('sqClose');
  const sqBody = $('sqBody');

  let lastFocus: HTMLElement | null = null;

  function openModal(el: HTMLElement | null) {
    if (!el) return;
    lastFocus = document.activeElement as HTMLElement;
    el.classList.add('show');
    el.setAttribute('aria-hidden', 'false');
    scroller!.style.overflow = 'hidden';
    const btn = el.querySelector<HTMLButtonElement>('.qv-close,.sq-close,.sizeguide-close');
    btn?.focus({ preventScroll: true });
  }

  function closeModal(el: HTMLElement | null) {
    if (!el) return;
    el.classList.remove('show');
    el.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('.qv.show,.sq.show,.sizeguide.show')) {
      scroller!.style.overflow = '';
    }
    lastFocus?.focus?.({ preventScroll: true });
  }

  qvClose?.addEventListener('click', () => closeModal(quickView));
  quickView?.addEventListener('click', (e) => {
    if (e.target === quickView) closeModal(quickView);
  });
  sqClose?.addEventListener('click', () => closeModal(sizeQuiz));
  sizeQuiz?.addEventListener('click', (e) => {
    if (e.target === sizeQuiz) closeModal(sizeQuiz);
  });
  sizeGuideClose?.addEventListener('click', () => closeModal(sizeGuide));
  sizeGuide?.addEventListener('click', (e) => {
    if (e.target === sizeGuide) closeModal(sizeGuide);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (quickView?.classList.contains('show')) closeModal(quickView);
      if (sizeQuiz?.classList.contains('show')) closeModal(sizeQuiz);
      if (sizeGuide?.classList.contains('show')) closeModal(sizeGuide);
    }
  });

  function openQuickView(p: PublicProduct) {
    if (!qvBody) return;
    const stock = p.sizes
      .map((s) => {
        const st = p.stock[s] || 0;
        return `<button type="button" class="size ${st <= 0 ? 'sold' : ''} ${st > 0 && st <= 3 ? 'low-stock' : ''}" ${st <= 0 ? 'disabled' : ''} data-size="${s}">${s}<span class="stock">${st <= 0 ? 'SOLD' : st + ' left'}</span></button>`;
      })
      .join('');
    qvBody.innerHTML = `
      <h3>${p.name}</h3>
      <div class="spec">${p.nameAr} · ${p.sub}</div>
      <div class="price">${egp(p.price)}</div>
      <div class="spec">${p.sizeLabel} · ${p.code}</div>
      <div class="sizes">${stock}</div>
      <button class="cta" type="button" data-qvcta>اطلب دُلوقتي</button>
    `;
    openModal(quickView);
    const ctaBtn = qvBody.querySelector<HTMLButtonElement>('[data-qvcta]');
    let sel: string | null = null;
    qvBody.querySelectorAll<HTMLButtonElement>('.size').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.disabled) return;
        sel = b.dataset.size || null;
        qvBody.querySelectorAll('.size').forEach((c) =>
          c.setAttribute('aria-pressed', String((c as HTMLElement).dataset.size === sel))
        );
      });
    });
    ctaBtn?.addEventListener('click', () => {
      if (!sel) {
        toast('اختر مقاساً');
        return;
      }
      addLineAndGo(p, sel);
      closeModal(quickView);
    });
  }

  function openSizeQuiz() {
    if (!sqBody) return;
    const steps = [
      { q: 'طولك؟', opts: ['< 170', '170-180', '> 180'] },
      { q: 'وزنك؟', opts: ['< 65', '65-80', '> 80'] },
      { q: 'القصة المفضلة؟', opts: ['ضيقة', 'متوسطة', 'أوفرسايز'] },
    ];
    const answers: string[] = [];
    function render(step: number) {
      if (step >= steps.length) {
        const size = recommendSize(answers);
        sqBody!.innerHTML = `<h3>مقاسك المقترح</h3><div class="result">${size}</div><p style="margin-top:10px;font-size:10px;color:var(--steel)">OVERSIZE FIT · SIZE UP IF BETWEEN</p>`;
        return;
      }
      const s = steps[step];
      sqBody!.innerHTML = `<h3>ما هو مقاسي؟</h3><div class="q"><label>${s.q}</label>${s.opts
        .map((o) => `<button type="button" data-opt="${o}">${o}</button>`)
        .join('')}</div>`;
      sqBody!.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
        b.addEventListener('click', () => {
          answers[step] = b.dataset.opt || '';
          render(step + 1);
        });
      });
    }
    render(0);
    openModal(sizeQuiz);
  }

  function recommendSize(a: string[]) {
    const height = a[0] || '';
    const weight = a[1] || '';
    const fit = a[2] || '';
    if (fit === 'ضيقة') return 'M';
    if (height === '> 180' || weight === '> 80' || fit === 'أوفرسايز') return 'XL';
    if (height === '< 170' || weight === '< 65') return 'S';
    return 'L';
  }

  /* ---------------- share + wishlist ---------------- */
  function shareProduct(p: PublicProduct) {
    const text = `${p.name} — ${egp(p.price)} — SNAKE DROP 01`;
    const url = `${location.origin}/product/${p.slug}`;
    if (navigator.share) {
      navigator.share({ title: p.name, text, url }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(text + ' ' + url);
      toast('تم نسخ الرابط');
    }
  }

  const WISH_KEY = 'snake:wishlist';
  function getWish(): string[] {
    try {
      return JSON.parse(localStorage.getItem(WISH_KEY) || '[]');
    } catch {
      return [];
    }
  }
  function setWish(list: string[]) {
    localStorage.setItem(WISH_KEY, JSON.stringify(list));
  }
  function toggleWish(id: string) {
    const list = getWish();
    const i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1);
    else list.push(id);
    setWish(list);
    return list.includes(id);
  }

  /* ---------------- scroll ---------------- */
  const scrollProgress = $('scrollProgress');
  const scrollProgressI = scrollProgress?.querySelector('i') as HTMLElement | null;
  const snakePath = document.getElementById('snakePath') as unknown as SVGPathElement | null;
  let snakeLen = 0;
  try {
    snakeLen = snakePath ? snakePath.getTotalLength() : 0;
    if (snakePath) {
      snakePath.style.strokeDasharray = String(snakeLen);
      snakePath.style.strokeDashoffset = String(snakeLen);
    }
  } catch {
    snakeLen = 0;
  }

  let settleTimer = 0;
  function scheduleSettle() {
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      const slides = [...slidesEl!.children] as HTMLElement[];
      if (!slides.length) return;
      const yNow = scroller!.scrollTop;
      const firstTop = slides[0].offsetTop;
      const lastTop = slides[slides.length - 1].offsetTop;
      if (yNow < firstTop - scroller!.clientHeight * 0.5 || yNow > lastTop + 24) return;
      let target = firstTop;
      let best = Infinity;
      for (const s of slides) {
        const d = Math.abs(s.offsetTop - yNow);
        if (d < best) {
          best = d;
          target = s.offsetTop;
        }
      }
      if (best > 24) scroller!.scrollTo({ top: target, behavior: 'smooth' });
    }, 130);
  }

  scroller.addEventListener(
    'scroll',
    () => {
      const y = scroller.scrollTop;
      const h = scroller.clientHeight;

      const first = slidesEl.firstElementChild as HTMLElement | null;
      const last = slidesEl.lastElementChild as HTMLElement | null;
      let barShow = false;
      let feedVisible = true;
      if (first && last) {
        const start = first.offsetTop - h * 0.35;
        const end = last.offsetTop + last.offsetHeight - h * 0.5;
        barShow = y > start && y < end;
        bar!.classList.toggle('show', barShow);

        const feedEnd = last.offsetTop + last.offsetHeight - h * 0.15;
        feedVisible = y < feedEnd;
        emitFeed(state.index >= 0 ? state.index : 0, feedVisible, y < h - 1);
      }

      if (heroStrip && y < h) {
        heroStrip.style.transform = `translateY(${-y * 0.18}px)`;
        heroStrip.style.opacity = String(Math.max(0, 1 - y / (h * 0.85)));
      }

      const max = scroller.scrollHeight - scroller.clientHeight;
      const pct = max > 0 ? (y / max) * 100 : 0;
      if (scrollProgressI) scrollProgressI.style.width = pct + '%';
      if (snakeLen && snakePath) snakePath.style.strokeDashoffset = String(snakeLen * (1 - pct / 100));

      const footEl = document.querySelector<HTMLElement>('.foot');
      const footTop = footEl ? footEl.offsetTop : Number.POSITIVE_INFINITY;

      if (backTop) {
        backTop.classList.toggle('show', y > 600 && !feedVisible && y < footTop - h * 0.45);
        backTop.style.bottom = '';
      }

      const heroEl = document.querySelector<HTMLElement>('.hero');
      const heroH = heroEl ? heroEl.offsetHeight : 0;
      const showSticky = y > heroH * 0.6 && !barShow && y < footTop - h * 0.35;
      stickyCta?.classList.toggle('show', showSticky);

      const idx = state.index;
      if (PRODUCTS[idx]) {
        if (stickyCtaName) stickyCtaName.textContent = PRODUCTS[idx].name;
        if (stickyCtaPrice) stickyCtaPrice.textContent = egp(PRODUCTS[idx].price);
      }

      dotBtns.forEach((b, i) => b.classList.toggle('active', i === state.index));

      const remaining = dropEnd - Date.now();
      countdownEl?.classList.toggle('urgent', remaining > 0 && remaining < 3600000);
      scheduleSettle();
    },
    { passive: true }
  );

  /* ---------------- custom cursor ---------------- */
  const cursor = $('cursor');
  const isDesktopCursor = window.matchMedia('(min-width:900px) and (pointer:fine)').matches;
  if (cursor && isDesktopCursor) {
    let cx = 0;
    let cy = 0;
    let tx = 0;
    let ty = 0;
    window.addEventListener('mousemove', (e) => {
      tx = e.clientX;
      ty = e.clientY;
      cursor.style.opacity = '1';
    });
    window.addEventListener('mouseleave', () => {
      cursor.style.opacity = '0';
    });
    document.querySelectorAll('button, .size, .hero-word, a').forEach((el) => {
      el.addEventListener('mouseenter', () => cursor.classList.add('big'));
      el.addEventListener('mouseleave', () => cursor.classList.remove('big'));
    });
    (function loop() {
      cx += (tx - cx) * 0.18;
      cy += (ty - cy) * 0.18;
      cursor.style.transform = `translate(${cx}px,${cy}px) translate(-50%,-50%)`;
      requestAnimationFrame(loop);
    })();
  }

  /* ---------------- reveal ---------------- */
  const revealIo = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          revealIo.unobserve(e.target);
        }
      });
    },
    { root: scroller, threshold: 0.2 }
  );
  document.querySelectorAll('.reveal').forEach((el) => revealIo.observe(el));

  /* ---------------- toast ---------------- */
  let toastTimer: ReturnType<typeof setTimeout>;
  function toast(text: string) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1900);
  }

  /* ---------------- order → cart → checkout ---------------- */
  function addLineAndGo(p: PublicProduct, size: string) {
    if (navigator.vibrate) navigator.vibrate([12, 40, 12]);
    addToCart(
      {
        productId: p.id,
        slug: p.slug,
        name: p.name,
        nameAr: p.nameAr,
        size,
        color: state.color || p.variants?.[0] || '',
        price: p.price,
        image: p.frames[0] || p.images[0] || '/img/viper-hero.webp',
      },
      1
    );
    toast('تمت الإضافة — جاري التحويل للدفع…');
    setTimeout(() => {
      window.location.href = '/checkout';
    }, 550);
  }

  function order(p?: PublicProduct) {
    if (!p) return;
    if (!state.size) {
      sizesEl!.classList.remove('shake');
      void sizesEl!.offsetWidth;
      sizesEl!.classList.add('shake');
      toast('اختار المقاس الأول');
      return;
    }
    addLineAndGo(p, state.size);
  }

  cta.addEventListener('click', () => order(PRODUCTS[state.index] || PRODUCTS[0]));

  sizeGuideBtn?.addEventListener('click', () => openModal(sizeGuide));
  $('sizeQuizBtn')?.addEventListener('click', openSizeQuiz);

  function goShop() {
    window.location.assign('/shop');
  }
  mfCta?.addEventListener('click', goShop);
  $('footCta')?.addEventListener('click', goShop);

  if (PRODUCTS.length) select(0);
  emitFeed(0, true, true);

  /* ---------------- loader ---------------- */
  const loader = $('loader');
  const loaderCount = $('loaderCount');
  const loaderBar = $('loaderBar');
  let value = 0;
  const tick = setInterval(() => {
    value = Math.min(100, value + Math.random() * 18 + 6);
    if (loaderCount) loaderCount.textContent = pad(Math.floor(value));
    if (loaderBar) loaderBar.style.width = value + '%';
    if (value >= 100) {
      clearInterval(tick);
      setTimeout(() => {
        loader?.classList.add('done');
        document.body.classList.add('ready');
      }, 180);
    }
  }, 90);
}
