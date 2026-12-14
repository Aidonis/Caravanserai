(() => {
  const PROTOTYPES = {
    courtyard: {
      embedUrl: './prototypes/courtyard-final-frame.html?variant=B&embed=1',
      fullUrl: './prototypes/courtyard-final-frame.html?variant=B',
      hint: 'Tap a glowing wall lantern, open the Light wheel, pass Tea & Dates, or toggle Quiet Mode right inside the frame.',
      hasSkyControls: true,
    },
    caravan: {
      embedUrl: './prototypes/caravan-final-frame.html?variant=A&embed=1',
      fullUrl: './prototypes/caravan-final-frame.html?variant=A',
      hint: 'Switch between On the Road and Campsite, change Avatar State, pour from the Welcome Kettle, or preview the invite QR.',
      hasSkyControls: false,
    },
    lanterns: {
      embedUrl: './prototypes/dua-lanterns.html?variant=A&embed=1',
      fullUrl: './prototypes/dua-lanterns.html?variant=A',
      hint: 'Hold or tap the Rub-el-Hizb intention wheel, watch chain-swing physics on the wall hooks, and open the 24h Station Scroll Board.',
      hasSkyControls: false,
    },
  };

  const frame = document.getElementById('live-proto-frame');
  const tabs = Array.from(document.querySelectorAll('.proto-tab'));
  const skyBar = document.getElementById('sky-controls-bar');
  const skyPills = Array.from(document.querySelectorAll('.sky-pill'));
  const stageHint = document.getElementById('stage-hint');
  const fullLabLink = document.getElementById('full-lab-link');
  const heroLightBtn = document.getElementById('hero-light-btn');
  const loadButtons = Array.from(document.querySelectorAll('[data-load-proto]'));

  let activeKey = 'courtyard';
  let pendingPostAction = null;

  function postToFrame(payload) {
    if (!frame || !frame.contentWindow) return;
    frame.contentWindow.postMessage(payload, '*');
  }

  function selectPrototype(key, options = {}) {
    const config = PROTOTYPES[key];
    if (!config || !frame) return;

    const changed = activeKey !== key;
    activeKey = key;

    for (const tab of tabs) {
      const selected = tab.dataset.proto === key;
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    }

    if (skyBar) {
      skyBar.hidden = !config.hasSkyControls;
    }
    if (stageHint) {
      stageHint.textContent = config.hint;
    }
    if (fullLabLink) {
      fullLabLink.href = config.fullUrl;
    }

    if (changed || !frame.getAttribute('src')) {
      frame.src = config.embedUrl;
    }

    if (options.scroll) {
      const target = document.getElementById('live-frame');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }

  if (frame) {
    frame.addEventListener('load', () => {
      if (pendingPostAction) {
        const action = pendingPostAction;
        pendingPostAction = null;
        window.setTimeout(() => postToFrame(action), 180);
      }
    });
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      selectPrototype(tab.dataset.proto || 'courtyard');
    });
  }

  for (const pill of skyPills) {
    pill.addEventListener('click', () => {
      const hour = Number(pill.dataset.hour);
      if (!Number.isFinite(hour)) return;

      for (const item of skyPills) {
        item.classList.toggle('is-active', item === pill);
      }

      if (activeKey !== 'courtyard') {
        pendingPostAction = { type: 'setHour', hour };
        selectPrototype('courtyard');
      } else {
        postToFrame({ type: 'setHour', hour });
      }
    });
  }

  if (heroLightBtn) {
    heroLightBtn.addEventListener('click', () => {
      const stageEl = document.getElementById('live-frame');
      if (stageEl) {
        stageEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      if (activeKey !== 'courtyard') {
        pendingPostAction = { type: 'lightLantern' };
        selectPrototype('courtyard');
      } else {
        postToFrame({ type: 'lightLantern' });
      }
    });
  }

  for (const btn of loadButtons) {
    btn.addEventListener('click', () => {
      const key = btn.dataset.loadProto;
      if (key) {
        selectPrototype(key, { scroll: true });
      }
    });
  }

  // Native <dialog> lightbox for painted plates and art comparisons
  const dialog = document.getElementById('plate-dialog');
  const dialogImg = document.getElementById('dialog-img');
  const dialogTitle = document.getElementById('dialog-title');
  const dialogClose = document.getElementById('dialog-close');
  const plateButtons = Array.from(document.querySelectorAll('[data-lightbox-src]'));

  for (const btn of plateButtons) {
    btn.addEventListener('click', () => {
      if (!dialog || !dialogImg || !dialogTitle) return;
      dialogImg.src = btn.dataset.lightboxSrc || '';
      dialogImg.alt = btn.dataset.lightboxAlt || '';
      dialogTitle.textContent = btn.dataset.lightboxTitle || 'Scene Plate';
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    });
  }

  if (dialogClose && dialog) {
    dialogClose.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) {
        dialog.close();
      }
    });
  }
})();
