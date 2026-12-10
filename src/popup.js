const DEFAULTS = {
  skipPreAd: true,
  hideGoods: true,
  hideSidebar: true,
  hideGiftIcons: true,
  hideGuides: true,
  strictClean: true,
};

const EMPTY = { skipped: 0, rescued: 0, goods: 0, resized: 0 };

const boxes = [...document.querySelectorAll('input[data-key]')];

chrome.storage.sync.get(DEFAULTS, (v) => {
  for (const box of boxes) {
    box.checked = v[box.dataset.key] !== false;
  }
});

for (const box of boxes) {
  box.addEventListener('change', () => {
    chrome.storage.sync.set({ [box.dataset.key]: box.checked });
  });
}

function renderStats() {
  chrome.storage.local.get({ stats: EMPTY }, (r) => {
    const st = r.stats || EMPTY;
    document.getElementById('skipped').textContent = st.skipped || 0;
    document.getElementById('goods').textContent = st.goods || 0;
    document.getElementById('resized').textContent = st.resized || 0;
    document.getElementById('rescued').textContent = st.rescued || 0;
  });
}

renderStats();

document.getElementById('reset').addEventListener('click', () => {
  chrome.storage.local.set({ stats: EMPTY }, renderStats);
});
