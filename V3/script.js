(() => {
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Hero: live depth contours ----------
     A drifting noise field, read as water depth, is traced with marching
     squares at fixed depths. The cursor lifts a smooth mound in the field,
     so the contours ring around it like a reef rising from the sea floor. */
  const canvas = document.querySelector('.hero__chart');
  const ctx = canvas.getContext('2d');
  const hero = document.querySelector('.hero');

  const CELL = 12;                       // grid spacing in CSS pixels
  const LEVELS = 14;                     // number of depth lines
  const ACCENT_LEVEL = 9;                // the one line drawn in the accent colour
  // Line colours come from the theme's CSS tokens and are re-read when the theme changes.
  const palette = { ink: '', accent: '', dark: false };
  function readPalette() {
    const css = getComputedStyle(document.documentElement);
    palette.ink = css.getPropertyValue('--contour-ink').trim();
    palette.accent = css.getPropertyValue('--contour-accent').trim();
    palette.dark = document.documentElement.dataset.theme === 'dark';
  }
  readPalette();

  // Value noise with a fixed permutation, so the chart looks the same on every load.
  const perm = new Uint8Array(512);
  (() => {
    const p = Array.from({ length: 256 }, (_, i) => i);
    let seed = 1337;
    for (let i = 255; i > 0; i--) {
      seed = (seed * 16807) % 2147483647;
      const j = seed % (i + 1);
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  })();
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;
  const hash = (x, y) => perm[(perm[x & 255] + y) & 255] / 255;
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = fade(xf), v = fade(yf);
    return lerp(
      lerp(hash(xi, yi), hash(xi + 1, yi), u),
      lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u),
      v
    );
  }

  let w = 0, h = 0, cols = 0, rows = 0, field = new Float32Array(0);
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = hero.clientWidth;
    h = hero.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(w / CELL) + 1;
    rows = Math.ceil(h / CELL) + 1;
    field = new Float32Array(cols * rows);
  }

  // Cursor, eased so the mound glides rather than jumps.
  const pointer = { x: -9999, y: -9999, tx: -9999, ty: -9999, s: 0, ts: 0 };
  hero.addEventListener('pointermove', e => {
    const r = hero.getBoundingClientRect();
    pointer.tx = e.clientX - r.left;
    pointer.ty = e.clientY - r.top;
    if (pointer.x < -9000) { pointer.x = pointer.tx; pointer.y = pointer.ty; }
    pointer.ts = 1;
  });
  hero.addEventListener('pointerleave', () => { pointer.ts = 0; });

  function fill(t) {
    const scale = 0.0042;
    const radius = Math.max(140, Math.min(w, h) * 0.22);
    const r2 = radius * radius;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = i * CELL, y = j * CELL;
        let v =
          0.62 * noise(x * scale + t * 0.9, y * scale - t * 0.5) +
          0.28 * noise(x * scale * 2.1 - t * 0.6, y * scale * 2.1 + t * 0.7) +
          0.10 * noise(x * scale * 4.3 + 11, y * scale * 4.3 - t);
        v += (x / w) * 0.12;             // shelf deepens to the right
        if (pointer.s > 0.001) {
          const dx = x - pointer.x, dy = y - pointer.y;
          v += 0.32 * pointer.s * Math.exp(-(dx * dx + dy * dy) / r2);
        }
        field[j * cols + i] = v;
      }
    }
  }

  // Edge ids: 0 top, 1 right, 2 bottom, 3 left. Segments for each of the 16 cases.
  const SEGMENTS = [
    [], [[3, 2]], [[2, 1]], [[3, 1]],
    [[0, 1]], [[3, 0], [2, 1]], [[0, 2]], [[3, 0]],
    [[3, 0]], [[0, 2]], [[0, 1], [3, 2]], [[0, 1]],
    [[3, 1]], [[2, 1]], [[3, 2]], []
  ];

  function trace(level) {
    ctx.beginPath();
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const a = field[j * cols + i];             // top left
        const b = field[j * cols + i + 1];         // top right
        const c = field[(j + 1) * cols + i + 1];   // bottom right
        const d = field[(j + 1) * cols + i];       // bottom left
        const idx = (a > level) << 3 | (b > level) << 2 | (c > level) << 1 | (d > level);
        if (idx === 0 || idx === 15) continue;
        const x = i * CELL, y = j * CELL;
        const point = e => {
          switch (e) {
            case 0: return [x + CELL * (level - a) / (b - a), y];
            case 1: return [x + CELL, y + CELL * (level - b) / (c - b)];
            case 2: return [x + CELL * (level - d) / (c - d), y + CELL];
            default: return [x, y + CELL * (level - a) / (d - a)];
          }
        };
        for (const [e1, e2] of SEGMENTS[idx]) {
          const p1 = point(e1), p2 = point(e2);
          ctx.moveTo(p1[0], p1[1]);
          ctx.lineTo(p2[0], p2[1]);
        }
      }
    }
    ctx.stroke();
  }

  function draw(t) {
    pointer.x += (pointer.tx - pointer.x) * 0.08;
    pointer.y += (pointer.ty - pointer.y) * 0.08;
    pointer.s += (pointer.ts - pointer.s) * 0.04;

    fill(t);
    ctx.clearRect(0, 0, w, h);
    const lo = 0.22, hi = 0.92;
    for (let k = 0; k < LEVELS; k++) {
      const level = lo + (hi - lo) * (k + 0.5) / LEVELS;
      const accent = k === ACCENT_LEVEL;
      const major = k % 4 === 1;
      ctx.lineWidth = accent ? 1.4 : major ? 1 : 0.7;
      ctx.strokeStyle = accent
        ? `rgba(${palette.accent}, 0.85)`
        : `rgba(${palette.ink}, ${palette.dark ? (major ? 0.2 : 0.09) : (major ? 0.28 : 0.14)})`;
      trace(level);
    }
  }

  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(hero);

  resize();
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resize(); if (reduceMotion) draw(0); }, 120);
  });

  if (reduceMotion) {
    draw(0);
  } else {
    let last = 0;
    const start = performance.now();
    const loop = now => {
      // About 30 frames a second is plenty for water, and kind to laptops.
      if (visible && now - last > 33) {
        last = now;
        draw((now - start) / 1000 * 0.045);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /* ---------- Light and dark themes ---------- */
  const themeButton = document.querySelector('.theme');
  function labelThemeButton() {
    const dark = document.documentElement.dataset.theme === 'dark';
    themeButton.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  }
  labelThemeButton();
  themeButton.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) { /* private mode: the choice lasts this visit */ }
    labelThemeButton();
    readPalette();
    if (reduceMotion) draw(0);
  });

  /* ---------- Current section in the nav ---------- */
  const links = [...document.querySelectorAll('.bar__nav a')];
  const sections = links.map(a => document.querySelector(a.getAttribute('href')));
  const sectionObserver = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      links.forEach(a => {
        const on = a.getAttribute('href') === '#' + e.target.id;
        a.classList.toggle('is-current', on);
        if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
    }
  }, { rootMargin: '-45% 0px -50% 0px' });
  sections.forEach(s => sectionObserver.observe(s));

  /* ---------- Tiles fade up as they enter the screen ----------
     The hidden starting state is only applied when this script runs and
     motion is welcome, so the page stays readable without JavaScript. */
  if (!reduceMotion && 'IntersectionObserver' in window) {
    document.documentElement.classList.add('js-reveal');
    const revealObserver = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        revealObserver.unobserve(e.target);
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));
  }

  /* ---------- Projects gallery: previous and next ---------- */
  const gallery = document.querySelector('.gallery');
  const [prevBtn, nextBtn] = document.querySelectorAll('.round');
  function updateArrows() {
    const max = gallery.scrollWidth - gallery.clientWidth - 2;
    prevBtn.disabled = gallery.scrollLeft <= 2;
    nextBtn.disabled = gallery.scrollLeft >= max;
  }
  [prevBtn, nextBtn].forEach(btn => {
    btn.addEventListener('click', () => {
      const card = gallery.querySelector('.card');
      const step = card.getBoundingClientRect().width + 20;  // one card plus the gap
      gallery.scrollBy({ left: Number(btn.dataset.dir) * step, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  });
  gallery.addEventListener('scroll', updateArrows, { passive: true });
  window.addEventListener('resize', updateArrows);
  updateArrows();

  /* ---------- Copy email ---------- */
  const mail = document.querySelector('.mail');
  const label = mail.querySelector('.mail__label');
  let labelTimer;
  mail.addEventListener('click', async () => {
    const email = mail.dataset.email;
    try {
      await navigator.clipboard.writeText(email);
      label.textContent = 'Copied';
    } catch {
      window.location.href = 'mailto:' + email;
      return;
    }
    clearTimeout(labelTimer);
    labelTimer = setTimeout(() => { label.textContent = 'Copy email'; }, 2000);
  });

  document.querySelector('.year').textContent = new Date().getFullYear();
})();
