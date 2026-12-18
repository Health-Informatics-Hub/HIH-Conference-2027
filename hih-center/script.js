const header = document.querySelector('.site-header');
const menu = document.querySelector('.menu-btn');
const nav = document.querySelector('.nav');
const languageSwitch = document.querySelector('.language-switch');
const mobileNavigation = matchMedia('(max-width: 1100px)');

addEventListener('scroll', () => header.classList.toggle('scrolled', scrollY > 20), { passive: true });

function setMenuOpen(open) {
  nav.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
}
menu.addEventListener('click', () => setMenuOpen(!nav.classList.contains('open')));
nav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => setMenuOpen(false)));
mobileNavigation.addEventListener('change', () => setMenuOpen(false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    setMenuOpen(false);
    menu.focus();
  }
});

const translatedPage = languageSwitch ? new URL(languageSwitch.href) : null;
if (translatedPage) {
  function syncLanguageLink() {
    translatedPage.hash = /^#[\w-]+$/.test(location.hash) && document.getElementById(location.hash.slice(1))
      ? location.hash
      : '';
    languageSwitch.href = translatedPage.href;
  }
  syncLanguageLink();
  addEventListener('hashchange', syncLanguageLink);
}

const story = document.querySelector('main');
const stages = [...story.querySelectorAll(':scope > section')];
const chapterLinks = [...nav.querySelectorAll('a[href^="#"]')];
const chapterIds = new Set(chapterLinks.map(link => link.hash.slice(1)));
let chapter = '';

for (const stage of stages) {
  stage.classList.add('story-stage');
  if (chapterIds.has(stage.id)) chapter = stage.id;
  stage.dataset.chapter = chapter;
  const marker = document.createElement('span');
  marker.className = 'story-marker';
  marker.setAttribute('aria-hidden', 'true');
  const light = document.createElement('span');
  light.className = 'story-light';
  light.setAttribute('aria-hidden', 'true');
  stage.prepend(marker, light);
}
story.classList.add('has-story-rail');

let activeStage;
let scrollFrame = 0;
function updateStory() {
  scrollFrame = 0;
  const readingLine = Math.max(header.offsetHeight + 24, innerHeight * 0.32);
  const bounds = story.getBoundingClientRect();
  const atPageEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const progress = atPageEnd ? 1 : Math.min(1, Math.max(0, (readingLine - bounds.top) / bounds.height));
  story.style.setProperty('--story-progress', progress);
  const current = atPageEnd ? stages.at(-1) : stages.findLast(stage => stage.getBoundingClientRect().top <= readingLine);
  if (!current || current === activeStage) return;

  activeStage?.classList.remove('story-current');
  current.classList.add('story-current');
  activeStage = current;
  for (const link of chapterLinks) {
    if (link.hash === '#' + current.dataset.chapter) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
function scheduleStoryUpdate() {
  if (!scrollFrame) scrollFrame = requestAnimationFrame(updateStory);
}
addEventListener('scroll', scheduleStoryUpdate, { passive: true });
addEventListener('resize', scheduleStoryUpdate);
if ('ResizeObserver' in window) new ResizeObserver(scheduleStoryUpdate).observe(story);
updateStory();

if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const revealObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('visible');
      revealObserver.unobserve(entry.target);
    }
  }, { threshold: 0.12 });
  document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));
}
const process = document.querySelector('.process');
const processDetail = document.getElementById('process-detail');
if (process && processDetail) {
  const cards = Array.from(process.querySelectorAll('.process-card'));
  const detailIndex = document.getElementById('process-detail-index');
  const detailTitle = document.getElementById('process-detail-title');
  const detailDescription = document.getElementById('process-detail-description');
  const activate = card => {
    cards.forEach(item => {
      const active = item === card;
      item.classList.toggle('active', active);
      if (active) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    process.style.setProperty('--active-position', card.dataset.indicator);
    detailIndex.textContent = `${card.dataset.step} / ${String(cards.length).padStart(2, '0')}`;
    detailTitle.textContent = card.querySelector('h3').textContent;
    detailDescription.textContent = card.dataset.detail;
  };

  cards.forEach(card => {
    card.addEventListener('mouseenter', () => activate(card));
    card.addEventListener('focus', () => activate(card));
    card.addEventListener('click', () => activate(card));
    card.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activate(card);
      }
    });
  });
  activate(cards[0]);
}

const impactStory = document.querySelector('.impact-story');
if (impactStory) {
  const flow = impactStory.querySelector('.impact-flow');
  const detail = impactStory.querySelector('.impact-detail');
  const detailTitle = detail.querySelector('h3');
  const description = detail.querySelector('.impact-detail-example');
  const steps = [...flow.querySelectorAll('.impact-step')];
  const narrowImpact = matchMedia('(max-width: 680px)');
  let selectedStep = null;

  function positionDetail() {
    const mobileStep = narrowImpact.matches ? selectedStep : null;
    if (mobileStep && detail.parentElement !== mobileStep) mobileStep.append(detail);
    else if (!mobileStep && flow.nextElementSibling !== detail) flow.after(detail);
  }

  function selectImpactStep(step) {
    selectedStep = selectedStep === step ? null : step;
    const selectedIndex = steps.indexOf(selectedStep);
    steps.forEach((item, index) => {
      item.classList.toggle('is-connected', index < selectedIndex);
      item.querySelector('button').setAttribute('aria-expanded', String(item === selectedStep));
    });
    if (selectedStep) {
      detailTitle.textContent = selectedStep.querySelector('h3').textContent;
      description.textContent = selectedStep.dataset.example;
    }
    positionDetail();
    detail.hidden = !selectedStep;
  }

  steps.forEach((step, index) => {
    const button = step.querySelector('button');
    step.style.setProperty('--impact-delay', `${index * 110}ms`);
    button.disabled = false;
    button.addEventListener('click', () => selectImpactStep(step));
  });
  impactStory.querySelector('.impact-hint').hidden = false;
  narrowImpact.addEventListener('change', positionDetail);
}
const glow=document.querySelector('.cursor-glow');addEventListener('pointermove',e=>{glow.style.left=e.clientX+'px';glow.style.top=e.clientY+'px'},{passive:true});

const sculpture = document.querySelector('.hub-sculpture');
const coreLayers = document.getElementById('core-layers');
if (sculpture && coreLayers) {
  sculpture.setAttribute('aria-label', sculpture.dataset.openLabel);
  const choices = [...coreLayers.querySelectorAll('.core-layer-choices button')];
  const scene = sculpture.closest('.core-scene');
  const diagram = sculpture.querySelector('.core-diagram');
  const callout = document.getElementById('core-callout');
  const calloutTitle = callout.querySelector('strong');
  const notes = [...callout.querySelectorAll('p')];
  const layers = [...sculpture.querySelectorAll('.core-layer')];
  const tourButton = sculpture.closest('.core-explorer').querySelector('.core-tour-button');
  const tourLabel = tourButton.lastElementChild;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const welcomeDialog = document.querySelector('.welcome-dialog');
  const readingTime = 8500;
  let activeLayer = 0;
  let autoPending = !reducedMotion.matches;
  let playing = false;
  let finished = false;
  let inView = false;
  let timer;

  function selectLayer(index) {
    activeLayer = index;
    scene.dataset.layer = String(index);
    calloutTitle.textContent = choices[index].querySelector('.core-marker-name').textContent;
    choices.forEach((choice, layerIndex) => {
      const selected = index === layerIndex;
      choice.setAttribute('aria-pressed', String(selected));
      notes[layerIndex].hidden = !selected;
      layers[layerIndex].classList.toggle('is-selected', selected);
    });
  }

  function setCoreOpen(open) {
    coreLayers.hidden = !open;
    callout.hidden = !open;
    scene.classList.toggle('is-open', open);
    diagram.setAttribute('viewBox', open ? '0 0 940 480' : '0 0 700 480');
    sculpture.setAttribute('aria-expanded', String(open));
    sculpture.setAttribute('aria-label', open ? sculpture.dataset.closeLabel : sculpture.dataset.openLabel);
  }

  function setPlaying(active) {
    playing = active;
    tourButton.classList.toggle('is-playing', active);
    const label = active ? tourButton.dataset.pause
      : finished ? tourButton.dataset.replay : tourButton.dataset.play;
    tourLabel.textContent = label;
    callout.setAttribute('aria-live', active ? 'off' : 'polite');
  }

  function scheduleTour() {
    clearTimeout(timer);
    if (!inView || document.hidden || welcomeDialog?.open) return;
    if (autoPending) timer = setTimeout(() => startTour(true), 700);
    else if (playing) {
      timer = setTimeout(() => {
        if (activeLayer === layers.length - 1) {
          finished = true;
          setPlaying(false);
        } else {
          selectLayer(activeLayer + 1);
          scheduleTour();
        }
      }, readingTime);
    }
  }

  function startTour(restart) {
    autoPending = false;
    finished = false;
    setPlaying(true);
    if (restart) selectLayer(0);
    setCoreOpen(true);
    scheduleTour();
  }

  function pauseTour() {
    autoPending = false;
    clearTimeout(timer);
    setPlaying(false);
  }

  function chooseLayer(index) {
    finished = false;
    pauseTour();
    selectLayer(index);
  }

  sculpture.addEventListener('click', event => {
    const layer = event.target.closest('.core-layer');
    if (!coreLayers.hidden && layer) {
      chooseLayer(layers.indexOf(layer));
      return;
    }
    pauseTour();
    setCoreOpen(coreLayers.hidden);
  });
  choices.forEach((choice, index) => choice.addEventListener('click', () => chooseLayer(index)));
  tourButton.addEventListener('click', () => {
    if (playing) pauseTour();
    else startTour(finished || coreLayers.hidden);
  });
  new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= 0.35;
    scheduleTour();
  }, { threshold: 0.35 }).observe(sculpture);
  welcomeDialog?.addEventListener('close', scheduleTour);
  document.addEventListener('visibilitychange', scheduleTour);
  reducedMotion.addEventListener('change', event => {
    if (event.matches) pauseTour();
  });
  tourButton.hidden = false;
  selectLayer(0);
}
if (sculpture && matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
  sculpture.addEventListener('pointermove', event => {
    const bounds = sculpture.getBoundingClientRect();
    sculpture.style.setProperty('--yaw', ((event.clientX - bounds.left) / bounds.width - 0.5) * 12 + 'deg');
    sculpture.style.setProperty('--pitch', (0.5 - (event.clientY - bounds.top) / bounds.height) * 8 + 'deg');
  });
  sculpture.addEventListener('pointerleave', () => {
    sculpture.style.removeProperty('--yaw');
    sculpture.style.removeProperty('--pitch');
  });
}

const catPal = document.querySelector('.cat-pal');
if (catPal) {
  const trigger = catPal.querySelector('.cat-pal-trigger');
  const note = catPal.querySelector('.cat-note');
  const close = catPal.querySelector('.cat-note-close');
  const english = document.documentElement.lang === 'en';
  let autoWelcome = !note.hidden;
  const setOpen = open => {
    note.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    trigger.setAttribute('aria-label', open
      ? (english ? 'Hide the research cat welcome message' : 'ซ่อนข้อความต้อนรับจากน้องแมว')
      : (english ? 'Show the research cat welcome message' : 'เปิดข้อความต้อนรับจากน้องแมว'));
  };

  trigger.addEventListener('click', () => {
    autoWelcome = false;
    setOpen(note.hidden);
  });
  close.addEventListener('click', () => {
    autoWelcome = false;
    setOpen(false);
    trigger.focus();
  });
  note.querySelector('a').addEventListener('click', () => {
    autoWelcome = false;
    setOpen(false);
  });
  addEventListener('scroll', () => {
    if (autoWelcome && scrollY > 40) {
      autoWelcome = false;
      setOpen(false);
    }
  }, { passive: true });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !note.hidden && !document.querySelector('.welcome-dialog[open]')) {
      setOpen(false);
      trigger.focus();
    }
  });
}

const welcome = document.querySelector('.welcome-dialog');
if (welcome && typeof welcome.showModal === 'function') {
  const logo = welcome.querySelector('.welcome-logo');
  let yaw = -18;
  let pitch = 12;
  let drag = null;
  let didDrag = false;

  function rotateLogo() {
    logo.style.setProperty('--welcome-yaw', yaw + 'deg');
    logo.style.setProperty('--welcome-pitch', pitch + 'deg');
  }

  logo.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    didDrag = false;
    drag = { x: event.clientX, y: event.clientY, yaw, pitch };
    logo.setPointerCapture(event.pointerId);
  });
  logo.addEventListener('pointermove', event => {
    if (!drag || !logo.hasPointerCapture(event.pointerId)) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    if (!didDrag && Math.hypot(x, y) < 6) return;
    didDrag = true;
    yaw = drag.yaw + x * 1.35;
    pitch = Math.max(-48, Math.min(48, drag.pitch - y * .65));
    rotateLogo();
  });
  logo.addEventListener('lostpointercapture', () => { drag = null; });
  logo.addEventListener('click', event => {
    if (didDrag && event.detail > 0) return;
    yaw += 45;
    pitch = 12;
    rotateLogo();
  });

  welcome.querySelectorAll('[data-welcome-close]').forEach(button => {
    button.addEventListener('click', () => welcome.close());
  });
  const navigation = performance.getEntriesByType('navigation')[0];
  const previousPage = document.referrer ? new URL(document.referrer) : null;
  const switchedLanguage = translatedPage && navigation?.type === 'navigate'
    && previousPage?.origin === translatedPage.origin
    && (previousPage.pathname === translatedPage.pathname
      || (previousPage.pathname.endsWith('/') && previousPage.pathname + 'index.html' === translatedPage.pathname));
  if (!switchedLanguage && !location.hash && navigation?.type !== 'reload') welcome.showModal();
}
