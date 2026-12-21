/*
 * Landing page "Tướng" section: hero list on the left, detail card on the right. Hovering (or focusing / tapping) a
 * hero shows its portrait, passive and 3 skills; the preview plays the skill animation captured in the real game
 * (tools/capture/heroCards.ts), cycling 1 → 2 → 3 unless the visitor points at a skill.
 */
import { HERO_ART, heroCards, heroPortraitUrl, skillStripUrl, stripFrameAt, type HeroCard } from './heroArt';

const AUTO_NEXT_LOOPS = 2;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function mountHeroExplorer(list: HTMLElement, card: HTMLElement): void {
  const heroes = heroCards();
  const count = document.getElementById('lp-hero-count');
  if (count) count.textContent = String(heroes.length);

  let hero: HeroCard = heroes[0]!;
  let slot = 1;
  let pinned = false; // the visitor points at a skill: no auto-advance
  let startedAt = performance.now();
  let raf = 0;
  let visible = false;
  const loaded = new Map<string, boolean>(); // strip url -> loaded ok

  // ---- hero list ----
  const buttons = heroes.map((h) => {
    const li = el('li');
    const b = el('button', 'lp-hero-btn');
    b.type = 'button';
    b.style.setProperty('--c', h.color);
    b.dataset.hero = h.id;
    b.append(h.name, el('small', undefined, ` · ${h.role}`));
    const pick = (): void => select(h);
    b.addEventListener('mouseenter', pick);
    b.addEventListener('focus', pick);
    b.addEventListener('click', pick);
    li.append(b);
    return { li, b, id: h.id };
  });
  list.replaceChildren(...buttons.map((x) => x.li));

  // ---- card skeleton ----
  const preview = el('div', 'hc-preview');
  const strip = el('div', 'hc-strip');
  strip.style.backgroundSize = `${HERO_ART.frames * 100}% 100%`;
  const previewLabel = el('span', 'hc-preview-label');
  const previewMissing = el('span', 'hc-preview-missing', 'Chưa có ảnh minh hoạ');
  preview.append(strip, previewMissing, previewLabel);

  const portrait = el('img', 'hc-portrait');
  portrait.width = HERO_ART.portrait;
  portrait.height = HERO_ART.portrait;
  portrait.alt = '';
  portrait.addEventListener('error', () => (portrait.style.visibility = 'hidden'));
  portrait.addEventListener('load', () => (portrait.style.visibility = 'visible'));
  const name = el('h3', 'hc-name');
  const title = el('p', 'hc-title');
  const tags = el('p', 'hc-tags');
  const headText = el('div');
  headText.append(name, title, tags);
  const head = el('header', 'hc-head');
  head.append(portrait, headText);

  const passive = el('div', 'hc-passive');
  const skills = el('ol', 'hc-skills');
  card.replaceChildren(preview, head, passive, skills);
  card.hidden = false;
  skills.addEventListener('mouseleave', () => {
    pinned = false;
  });

  function render(): void {
    for (const x of buttons) x.b.classList.toggle('is-active', x.id === hero.id);
    card.style.setProperty('--c', hero.color);
    portrait.src = heroPortraitUrl(hero.id);
    portrait.alt = `Chân dung ${hero.name}`;
    name.textContent = hero.name;
    title.textContent = hero.title;
    tags.textContent = `${hero.role} · ${hero.world} · ${hero.difficulty}`;

    passive.replaceChildren(
      el('b', undefined, `Nội tại · ${hero.passive.name}`),
      el('p', undefined, hero.passive.description),
      el('p', 'hc-trait', `Đặc tính hệ ${hero.role.toLowerCase()}: ${hero.classTrait}`),
    );

    skills.replaceChildren(
      ...hero.skills.map((s) => {
        const li = el('li', 'hc-skill');
        li.tabIndex = 0;
        li.dataset.slot = String(s.slot);
        const body = el('div');
        body.append(
          el('b', undefined, s.isUltimate ? `${s.name} (chiêu cuối)` : s.name),
          el('small', undefined, s.meta),
          el('p', undefined, s.description),
        );
        li.append(el('kbd', undefined, String(s.slot)), body);
        const point = (): void => {
          pinned = true;
          showSkill(s.slot);
        };
        li.addEventListener('mouseenter', point);
        li.addEventListener('focus', point);
        li.addEventListener('click', point);
        return li;
      }),
    );
    showSkill(slot);
  }

  function showSkill(n: number): void {
    slot = n;
    startedAt = performance.now();
    const s = hero.skills[n - 1]!;
    previewLabel.textContent = `${n} · ${s.name}`;
    for (const li of skills.children) (li as HTMLElement).classList.toggle('is-active', (li as HTMLElement).dataset.slot === String(n));
    const url = skillStripUrl(hero.id, n);
    strip.style.backgroundImage = `url("${url}")`;
    strip.style.backgroundPositionX = '0%';
    const known = loaded.get(url);
    previewMissing.hidden = known !== false;
    if (known === undefined) {
      // probe once: a missing strip shows a note instead of an empty box
      const img = new Image();
      img.onload = () => {
        loaded.set(url, true);
        if (strip.style.backgroundImage.includes(url)) previewMissing.hidden = true;
      };
      img.onerror = () => {
        loaded.set(url, false);
        if (strip.style.backgroundImage.includes(url)) previewMissing.hidden = false;
      };
      img.src = url;
    }
  }

  function select(h: HeroCard): void {
    if (h.id === hero.id) return;
    hero = h;
    slot = 1;
    pinned = false;
    render();
  }

  // ---- playback: only while the card is on screen (saves CPU on a long page) ----
  const loopMs = HERO_ART.frames * HERO_ART.frameMs + HERO_ART.holdMs;
  let lastFrame = -1;
  function tick(now: number): void {
    raf = 0;
    if (!visible || !card.isConnected) return;
    const elapsed = now - startedAt;
    if (!pinned && elapsed >= loopMs * AUTO_NEXT_LOOPS) {
      showSkill((slot % 3) + 1);
    } else {
      const f = stripFrameAt(elapsed);
      if (f !== lastFrame) {
        lastFrame = f;
        strip.style.backgroundPositionX = `${(f / (HERO_ART.frames - 1)) * 100}%`;
      }
    }
    raf = requestAnimationFrame(tick);
  }
  new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    if (visible && !raf) {
      startedAt = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }).observe(card);

  render();
}
