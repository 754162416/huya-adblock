(() => {
  'use strict';

  if (window.__HY_CLEAN__) return;

  const DEFAULTS = {
    skipPreAd: true,
    hideSidebar: true,
    hideGiftIcons: true,
    hideGuides: true,
    hideGoods: true,
  };

  const CFG = {
    skipSelectors: ['.ab-skip'],
    adWrapSelector: '.pre-ab-new-wrap',
    pipSelector: '#pre-ab-video',
    rescueAfterMs: 3000,
    orphanAfterMs: 1500,
    tickMs: 250,
  };

  let opts = { ...DEFAULTS };
  const stats = { skipped: 0, rescued: 0, goods: 0, rooms: 0 };
  const killed = [];
  window.__HY_CLEAN__ = { version: '1.2.0', stats, opts, killed };

  const log = (...a) => console.log('%c[虎牙净化]', 'color:#FF9D00;font-weight:600', ...a);

  // ---------- 样式 ----------
  function buildCss() {
    const r = [];
    if (opts.hideSidebar) {
      r.push('#public-screen-ab{display:none!important}');
      r.push('#J_roomSideTop{height:auto!important;min-height:0!important;margin-bottom:0!important}');
    }
    if (opts.hideGoods) {
      // 「主播优选」等带货浮层、游戏推广卡片全部走这个容器，整块干掉最彻底
      r.push('#player-ext-wrap{display:none!important}');
      r.push('[data-ext-uuid]{display:none!important}');
      // 但虎牙会把它改挂到别处（body 下、播放器兄弟节点），此时上面的容器选择器全部失效。
      // 唯一的稳定特征是这个 iframe 自己的来源域名，用属性选择器兜住。
      r.push('iframe[src*="ext.huya.com"]{display:none!important}');
      r.push('iframe[src*="ext-web-sub-frame"]{display:none!important}');
    }
    if (opts.hideGiftIcons) {
      r.push('.player-gift-left .diy-activity-icon{display:none!important}');
      r.push('.player-gift-left .ab-icon{display:none!important}');
      // front-*_web_video_com 是外部投放的活动图标（传奇、领主争霸、拉轰西游这类页游）
      r.push('[id^="front-"][id$="_web_video_com"]{display:none!important}');
    }
    if (opts.hideGuides) {
      r.push('#player-login-guide-tip{display:none!important}');
      r.push('#J-room-platform-vip-banner{display:none!important}');
      r.push('.common-popup{display:none!important}');
      r.push('.new-reward-ab-container>.bg{display:none!important}');
    }
    return r.join('\n');
  }

  let lastCss = null;

  // document_start 时 <head> 可能还不存在，所以每轮都补一次；
  // 内容没变就不重写，避免触发无谓的样式重算。
  function ensureStyle() {
    const css = buildCss();
    const existing = document.getElementById('__hy_clean_css');
    if (existing) {
      if (css !== lastCss) {
        existing.textContent = css;
        lastCss = css;
      }
      return;
    }
    const root = document.head || document.documentElement;
    if (!root) return;
    const s = document.createElement('style');
    s.id = '__hy_clean_css';
    s.textContent = css;
    lastCss = css;
    root.appendChild(s);
  }

  // ---------- 配置 ----------
  function safeGet(fn) {
    try {
      if (!chrome || !chrome.storage) return;
      fn(chrome.storage);
    } catch (e) {
      /* 扩展上下文失效时静默 */
    }
  }

  function loadOpts() {
    safeGet((storage) => {
      storage.sync.get(DEFAULTS, (v) => {
        if (chrome.runtime && chrome.runtime.lastError) return;
        opts = { ...DEFAULTS, ...v };
        window.__HY_CLEAN__.opts = opts;
        lastCss = null;
        ensureStyle();
      });
    });
  }

  function watchOpts() {
    safeGet((storage) => {
      storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') return;
        let dirty = false;
        for (const k of Object.keys(DEFAULTS)) {
          if (k in changes) {
            opts[k] = changes[k].newValue;
            dirty = true;
          }
        }
        if (dirty) {
          window.__HY_CLEAN__.opts = opts;
          lastCss = null;
          ensureStyle();
        }
      });
    });
  }

  function bump(key) {
    safeGet((storage) => {
      storage.local.get({ stats: { skipped: 0, rescued: 0, goods: 0 } }, (r) => {
        if (chrome.runtime && chrome.runtime.lastError) return;
        const st = r.stats || { skipped: 0, rescued: 0, goods: 0 };
        st[key] = (st[key] || 0) + 1;
        storage.local.set({ stats: st });
      });
    });
  }

  // ---------- 轻提示 ----------
  let toastEl = null;
  let toastTimer = 0;
  function toast(msg) {
    if (!document.body) return;
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = '__hy_clean_toast';
      toastEl.style.cssText = [
        'position:fixed',
        'right:20px',
        'bottom:96px',
        'z-index:2147483647',
        'padding:8px 14px',
        'border-radius:8px',
        'background:rgba(22,22,24,.9)',
        'color:#fff',
        'font:13px/1.4 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif',
        'letter-spacing:.2px',
        'pointer-events:none',
        'opacity:0',
        'transition:opacity .22s ease',
      ].join(';');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    requestAnimationFrame(() => {
      toastEl.style.opacity = '1';
    });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.style.opacity = '0';
    }, 1800);
  }

  // ---------- 主策略：点原生「跳过」 ----------
  function trySkip() {
    if (!opts.skipPreAd) return false;
    for (const sel of CFG.skipSelectors) {
      const btn = document.querySelector(sel);
      if (!btn) continue;
      if (btn.dataset.hySkipped === '1') continue;
      const cls = typeof btn.className === 'string' ? btn.className : '';
      if (/disabled|forbid|gray/i.test(cls)) continue;
      btn.dataset.hySkipped = '1';
      btn.click();
      stats.skipped += 1;
      bump('skipped');
      log('已点击跳过', stats.skipped);
      toast('已跳过进房广告');
      return true;
    }
    return false;
  }

  // ---------- 兜底：正片被关在广告小窗里时强制搬回 ----------
  let adWrapSince = 0;
  let orphanSince = 0;

  function rescueIfStuck() {
    if (!opts.skipPreAd) return;
    const video = document.querySelector('#hy-video');
    const playerVideo = document.querySelector('#player-video');
    if (!video || !playerVideo) return;

    if (video.parentElement === playerVideo) {
      adWrapSince = 0;
      orphanSince = 0;
      return;
    }

    const wrap = document.querySelector(CFG.adWrapSelector);
    if (wrap) {
      if (!adWrapSince) adWrapSince = Date.now();
    } else {
      adWrapSince = 0;
    }

    // 判断容器是否被主动隐藏。不能用尺寸判断：页面刚加载时播放器还没布局，
    // 宽度本来就是 0，那不是卡住，误判会打断虎牙的进房流程让它重插一次广告。
    const holder = video.parentElement;
    if (!holder) return;
    const holderHidden = getComputedStyle(holder).display === 'none';
    if (holderHidden) {
      if (!orphanSince) orphanSince = Date.now();
    } else {
      orphanSince = 0;
    }

    const adStuck = adWrapSince > 0 && Date.now() - adWrapSince > CFG.rescueAfterMs;
    const orphanStuck = orphanSince > 0 && Date.now() - orphanSince > CFG.orphanAfterMs;
    if (!adStuck && !orphanStuck) return;

    if (wrap) wrap.style.setProperty('display', 'none', 'important');
    const pip = document.querySelector(CFG.pipSelector);
    if (pip) pip.style.setProperty('display', 'none', 'important');

    playerVideo.appendChild(video);
    video.style.setProperty('width', '100%', 'important');
    video.style.setProperty('height', '100%', 'important');
    video.style.setProperty('position', 'relative', 'important');
    video.play().catch(() => {});

    adWrapSince = 0;
    orphanSince = 0;
    stats.rescued += 1;
    bump('rescued');
    log('已强制把正片搬回播放器', stats.rescued);
    toast('已移除进房广告');
  }

  // ---------- 兜底：扩展广告位没被 CSS 拦住时，按结构特征清掉 ----------
  // 「主播优选」这类带货浮层是 iframe，虎牙偶尔会把它挂到 #player-ext-wrap 之外，
  // 所以不能只靠 CSS 选择器，得按「播放器内出现大尺寸 iframe」这个特征兜底。
  let goodsCheckAt = 0;

  function killExtFrames() {
    if (!opts.hideGoods) return;
    const now = Date.now();
    if (now - goodsCheckAt < 1000) return;
    goodsCheckAt = now;

    const wrap = document.querySelector('#player-wrap') || document.querySelector('#videoContainer');
    if (!wrap) return;

    for (const frame of wrap.querySelectorAll('iframe')) {
      const b = frame.getBoundingClientRect();
      if (b.width < 80 || b.height < 60) continue;
      if (getComputedStyle(frame).display === 'none') continue;

      let box = frame.parentElement;
      for (let i = 0; i < 5 && box; i++) {
        const cls = typeof box.className === 'string' ? box.className : '';
        if ((box.dataset && box.dataset.extUuid) || /popup|ext/i.test(cls)) break;
        box = box.parentElement;
      }
      if (!box || box === wrap) continue;

      box.style.setProperty('display', 'none', 'important');
      stats.goods += 1;
      log('已移除扩展广告位', stats.goods);
    }
  }

  // 万一浮层是普通 DOM 而不是 iframe，就找它自己的关闭按钮点掉
  const GOODS_WORDS = ['主播优选', '立即体验', '限时秒杀'];

  function closeGoodsPopup() {
    if (!opts.hideGoods) return;
    const now = Date.now();
    if (now - goodsCheckAt < 1000) return;

    const wrap = document.querySelector('#player-wrap');
    if (!wrap) return;

    const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT);
    let node;
    let anchor = null;
    while ((node = walker.nextNode())) {
      const t = (node.nodeValue || '').trim();
      if (t && GOODS_WORDS.some((w) => t === w || t.startsWith(w))) {
        anchor = node.parentElement;
        break;
      }
    }
    if (!anchor) return;

    let box = anchor;
    let shell = null;
    for (let i = 0; i < 6 && box && box !== wrap; i++) {
      const btn = box.querySelector(
        '[class*="close" i], [class*="Close"], .close-btn, [aria-label*="关闭"]'
      );
      if (btn) {
        btn.click();
        stats.goods += 1;
        log('已关闭带货浮层', stats.goods);
        return;
      }
      const cs = getComputedStyle(box);
      if (cs.position === 'absolute' || cs.position === 'fixed') shell = box;
      box = box.parentElement;
    }

    // 没有关闭按钮就整块隐藏。只在这里做，因为文字匹配已经足够具体，
    // 且限定在播放器内，不会误伤聊天区。
    if (shell) {
      shell.style.setProperty('display', 'none', 'important');
      stats.goods += 1;
      killed.push({ where: 'goodsText', cls: typeof shell.className === 'string' ? shell.className.slice(0, 60) : null });
      log('已隐藏带货浮层（无关闭按钮）', stats.goods);
    }
  }

  // ---------- 兜底：不管广告 iframe 挂在哪，按来源域名全局清掉 ----------
  // 实测虎牙会把 ext.huya.com 的带货 iframe 从 #player-ext-wrap 挪到别处，
  // 此时所有容器选择器都失效，唯一稳定的特征只剩 iframe 自己的 src。
  const EXT_SRC = /ext\.huya\.com|ext-web-sub-frame/i;
  const WRAP_RE = /popup|ext-|ext_|advert|adslot|banner|float|goods|accshop|recommend/i;
  const PLAYER_IDS = ['player-wrap', 'videoContainer', 'liveRoomObj', 'J_playerMain', 'player-video'];

  let shadowScanAt = 0;
  let restored = false;

  function collectIframes(withShadow) {
    const out = [...document.querySelectorAll('iframe')];
    if (!withShadow || !document.body) return out;
    for (const el of document.body.querySelectorAll('*')) {
      if (el.shadowRoot) out.push(...el.shadowRoot.querySelectorAll('iframe'));
    }
    return out;
  }

  function isPlayerNode(n) {
    return !n || n === document.body || n === document.documentElement || PLAYER_IDS.includes(n.id);
  }

  function hideExtFrame(frame) {
    if (frame.dataset.hyHidden === '1') return false;

    // 一起收掉广告外壳，避免留下空白底板；只往上收到播放器容器为止
    const shelves = [];
    let node = frame.parentElement;
    for (let i = 0; i < 5 && !isPlayerNode(node); i++) {
      const cls = typeof node.className === 'string' ? node.className : '';
      const hasMark = WRAP_RE.test(cls) || WRAP_RE.test(node.id || '') || (node.dataset && node.dataset.extUuid);
      if (!hasMark) break;
      shelves.push(node);
      node = node.parentElement;
    }

    frame.style.setProperty('display', 'none', 'important');
    frame.dataset.hyHidden = '1';
    for (const s of shelves) s.style.setProperty('display', 'none', 'important');

    stats.goods += 1;
    if (killed.length < 40) {
      killed.push({
        where: 'extFrame',
        src: String(frame.src || '').slice(0, 90),
        shelves: shelves.map((n) => (n.id ? '#' + n.id : '.' + String(n.className).trim().split(/\s+/)[0])),
      });
    }
    return true;
  }

  function restoreExtFrames() {
    for (const f of document.querySelectorAll('iframe[data-hy-hidden]')) {
      f.style.removeProperty('display');
      delete f.dataset.hyHidden;
    }
  }

  function sweepExtFrames() {
    if (!opts.hideGoods) {
      if (restored) return;
      restored = true;
      restoreExtFrames();
      return;
    }
    restored = false;

    // 全量遍历很贵，只有在需要时才扫影子根；普通 iframe 每轮都查
    const now = Date.now();
    const withShadow = now - shadowScanAt > 10000;
    if (withShadow) shadowScanAt = now;

    for (const f of collectIframes(withShadow)) {
      if (!EXT_SRC.test(f.src || '')) continue;
      if (hideExtFrame(f)) {
        log('已移除扩展广告 iframe', stats.goods);
        toast('已移除带货广告');
      }
    }
  }

  // 「点击下方小黄车购买」这类引导气泡没有稳定类名，文案也是图片，
  // 只能按位置兜底：播放器左下角出现的图片块，排除水印和弹幕后一律清掉。
  let cornerCheckAt = 0;

  function killCornerAds() {
    if (!opts.hideGoods) return;
    const now = Date.now();
    if (now - cornerCheckAt < 1500) return;
    cornerCheckAt = now;

    // 气泡可能挂在 #videoContainer 里，也可能在兄弟节点 #J_roomPlayerLayer 上
    const wrap = document.querySelector('#J_playerMain') || document.querySelector('#videoContainer');
    if (!wrap) return;
    const pb = wrap.getBoundingClientRect();
    if (!pb.width) return;

    // 底栏顶部：气泡浮在它上方，功能按钮在它内部。
    // 用几何位置区分，比按 DOM 归属判断可靠 —— 气泡往往是底栏图标的绝对定位子元素。
    const giftEl = document.querySelector('#player-gift-wrap');
    const giftTop = giftEl ? giftEl.getBoundingClientRect().top : Infinity;

    for (const el of wrap.querySelectorAll('div, img, span, a, section')) {
      const b = el.getBoundingClientRect();
      if (b.width < 50 || b.width > 340) continue;
      if (b.height < 35 || b.height > 300) continue;
      if (b.x - pb.x > pb.width * 0.35) continue;
      if (b.y - pb.y < pb.height * 0.45) continue;
      if (b.bottom > giftTop + 4) continue;

      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      if (el.id === 'player-watermark') continue;
      if (el.closest('#danmuwrap, #player-ctrl-wrap')) continue;

      const isImg = el.tagName === 'IMG';
      const hasImg = isImg || el.querySelector('img');
      const hasBg = cs.backgroundImage && cs.backgroundImage !== 'none';
      if (!hasImg && !hasBg) continue;

      el.style.setProperty('display', 'none', 'important');
      stats.goods += 1;
      killed.push({
        id: el.id || null,
        cls: typeof el.className === 'string' ? el.className : null,
        box: [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)],
        bg: (cs.backgroundImage || '').slice(0, 60),
      });
      log('已移除角标推广', stats.goods);
    }
  }

  // ---------- 循环 ----------
  function tick() {
    trySkip();
    rescueIfStuck();
    killExtFrames();
    sweepExtFrames();
    closeGoodsPopup();
    killCornerAds();
  }

  let lastHref = '';
  function onNavigate() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    stats.rooms += 1;
    adWrapSince = 0;
    orphanSince = 0;
    lastCss = null;
    ensureStyle();
    tick();
  }

  function boot() {
    loadOpts();
    watchOpts();
    ensureStyle();
    onNavigate();

    // 先注册循环，保证后续任何异常都不会让它停掉
    setInterval(() => {
      ensureStyle();
      onNavigate();
      tick();
    }, CFG.tickMs);

    const observe = () => {
      if (!document.documentElement) return;
      // 弹幕每帧都在改 style，不节流会把主线程拖死
      let pending = 0;
      const mo = new MutationObserver(() => {
        if (pending) return;
        pending = setTimeout(() => {
          pending = 0;
          ensureStyle();
          trySkip();
        }, 80);
      });
      mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style'],
      });
    };

    if (document.documentElement) observe();
    else document.addEventListener('DOMContentLoaded', observe, { once: true });

    log('已启用 v1.2.0');
  }

  boot();
})();
