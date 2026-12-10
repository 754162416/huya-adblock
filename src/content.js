(() => {
  'use strict';

  if (window.__HY_CLEAN__) return;

  const DEFAULTS = {
    skipPreAd: true,
    hideSidebar: true,
    hideGiftIcons: true,
    hideGuides: true,
    hideGoods: true,
    strictClean: true,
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
  const stats = { skipped: 0, rescued: 0, goods: 0, resized: 0, rooms: 0 };
  const killed = [];
  window.__HY_CLEAN__ = { version: '1.4.3', stats, opts, killed };

  const log = (...a) => console.log('%c[虎牙去广告]', 'color:#FF9D00;font-weight:600', ...a);

  // ---------- 样式 ----------
  function buildCss() {
    const r = [];
    if (opts.hideSidebar) {
      r.push('#public-screen-ab{display:none!important}');
      r.push('#J_roomSideTop{height:auto!important;min-height:0!important;margin-bottom:0!important}');
    }
    if (opts.hideGoods) {
      // 「主播优选」等带货浮层、游戏推广卡片全部走这个容器，整块干掉最彻底。
      // 用前缀而不是精确 id：虎牙还有 #player-ext-wrap-under-barrage 这类兄弟容器，
      // 弹幕上方/下方各挂一套，精确匹配会漏掉。
      r.push('[id^="player-ext-wrap"]{display:none!important}');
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
      storage.local.get({ stats: { skipped: 0, rescued: 0, goods: 0, resized: 0 } }, (r) => {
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
  const GOODS_WORDS = [
    '主播优选',
    '立即体验',
    '限时秒杀',
    '微粒贷',
    '进入小程序',
    '立即下载',
    '立即领取',
  ];

  function closeGoodsPopup() {
    if (!opts.hideGoods) return;
    const now = Date.now();
    if (now - goodsCheckAt < 1000) return;

    // 从 #player-wrap 往上放宽到 #J_playerMain：
    // 带货浮层不一定挂在 #player-wrap 里，也可能挂在 #videoContainer 或播放器层上。
    const wrap =
      document.querySelector('#J_playerMain') ||
      document.querySelector('#videoContainer') ||
      document.querySelector('#player-wrap');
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
  const EXT_SRC = /ext\.huya\.com|ext-web-sub-frame|hyext\.com|huyaext\.com/i;
  // 登录 / 小程序 / 支付 SDK，不是广告。误删会影响扫码登录和微信支付。
  const ALLOW_SRC = /open\.weixin\.qq\.com|game\.weixin\.qq\.com|res\.wx\.qq\.com|servicewechat\.com|tenpay/i;
  const WRAP_RE = /popup|ext-|ext_|advert|adslot|banner|float|goods|accshop|recommend/i;
  const PLAYER_IDS = ['player-wrap', 'videoContainer', 'liveRoomObj', 'J_playerMain', 'player-video'];

  let shadowScanAt = 0;
  let restored = false;

  // 每个 iframe 被虎牙抢回显示的次数 + 已经点掉的 src 名单。
  // 虎牙打开广告位时用的是内联 !important，优先级高于样式表里的 !important，
  // 所以「设一次 display:none」会被它翻回来。只能每轮重设，翻得太狠的直接摘节点。
  const frameState = new WeakMap();
  const hardBan = new Set();

  function collectIframes(withShadow) {
    const set = new Set(document.querySelectorAll('iframe'));
    if (withShadow && document.body) {
      for (const el of document.body.querySelectorAll('*')) {
        if (el.shadowRoot) for (const f of el.shadowRoot.querySelectorAll('iframe')) set.add(f);
      }
    }
    return [...set];
  }

  function isPlayerNode(n) {
    return !n || n === document.body || n === document.documentElement || PLAYER_IDS.includes(n.id);
  }

  function inPlayer(el) {
    return !!(el.closest && el.closest('#videoContainer, #J_playerMain, #player-wrap'));
  }

  function playerRect() {
    const stage = stageNode();
    return stage ? stage.getBoundingClientRect() : null;
  }

  // 屏幕几何判断：中心点落在播放器矩形里就算「盖在播放器上」。
  // 为什么不能只用 closest()：虎牙会把广告挂到 body 下的浮层容器、或者
  // #J_roomPlayerLayer 这种兄弟节点上，DOM 父子关系一断，closest 就失效，
  // 但视觉上它明明还压在播放器上。这时只有坐标是可靠的。
  function coversPlayer(el) {
    const pb = playerRect();
    if (!pb) return false;
    const b = el.getBoundingClientRect();
    if (b.width < 1 || b.height < 1) return false;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    return cx > pb.x && cx < pb.x + pb.width && cy > pb.y && cy < pb.y + pb.height;
  }

  function suppressFrame(frame, src) {
    // 已经被反复抢回过：这个 src 的广告位不再尝试隐藏，直接摘节点
    if (hardBan.has(src)) {
      try {
        frame.remove();
        stats.goods += 1;
      } catch (e) {
        /* 节点已不在 */
      }
      return;
    }

    let st = frameState.get(frame);
    if (!st) {
      st = { tries: 0, since: 0, counted: false };
      frameState.set(frame, st);
    }

    // 上一轮设成 none 之后又变回可见，说明虎牙用内联 !important 抢回了
    if (getComputedStyle(frame).display !== 'none') {
      st.tries += 1;
      if (!st.since) st.since = Date.now();
    }

    // 一起收掉广告外壳，避免留下空白底板；只往上收到播放器容器为止。
    // 中间可能夹着没有类名的 section 之类，不能一遇到就 break，
    // 否则 div.popup-xxx 这层壳收不到，iframe 摘掉后会剩一块空白。
    const shelves = [];
    let node = frame.parentElement;
    for (let i = 0; i < 6 && !isPlayerNode(node); i++) {
      const cls = typeof node.className === 'string' ? node.className : '';
      const hasMark = WRAP_RE.test(cls) || WRAP_RE.test(node.id || '') || (node.dataset && node.dataset.extUuid);
      if (hasMark) shelves.push(node);
      node = node.parentElement;
    }

    // 类名全都没命中（虎牙最近喜欢用随机哈希类名，或者干脆不给），
    // 就按几何收壳：直接父级尺寸像广告位时整块隐藏，
    // 否则摘掉 iframe 之后原地会剩一块黑底板，画面看着还是被占了。
    if (!shelves.length) {
      let p = frame.parentElement;
      for (let i = 0; i < 2 && p && !isPlayerNode(p); i++) {
        const pb = p.getBoundingClientRect();
        if (pb.width >= 120 && pb.height >= 80 && pb.width <= 820 && pb.height <= 700) shelves.push(p);
        p = p.parentElement;
      }
    }

    frame.style.setProperty('display', 'none', 'important');
    frame.dataset.hyHidden = '1';
    for (const s of shelves) {
      s.style.setProperty('display', 'none', 'important');
      s.dataset.hyShelf = '1';
    }

    if (!st.counted) {
      st.counted = true;
      stats.goods += 1;
      if (killed.length < 40) {
        killed.push({
          where: 'extFrame',
          src: String(src).slice(0, 90),
          shelves: shelves.map((n) => (n.id ? '#' + n.id : '.' + String(n.className).trim().split(/\s+/)[0])),
        });
      }
      log('已移除扩展广告 iframe', stats.goods);
      toast('已移除带货广告');
    }

    // 藏一次又被它翻回来，就别再拉锯了：直接摘掉节点，广告根本没机会渲染。
    // 阈值给 2 是为了留一轮观察 —— 有些房间这个 iframe 只是预加载，不会被打开。
    if (st.tries >= 2 && Date.now() - st.since > 200) {
      hardBan.add(src);
      try {
        frame.remove();
      } catch (e) {
        /* 忽略 */
      }
      log('广告位反复抢回显示，已直接移除节点');
    }
  }

  function restoreExtFrames() {
    for (const f of document.querySelectorAll('iframe[data-hy-hidden]')) {
      f.style.removeProperty('display');
      delete f.dataset.hyHidden;
    }
    for (const s of document.querySelectorAll('[data-hy-shelf], [data-hy-panel]')) {
      s.style.removeProperty('display');
      delete s.dataset.hyShelf;
      delete s.dataset.hyPanel;
    }
    hardBan.clear();
  }

  function sweepExtFrames() {
    if (!opts.hideGoods) {
      if (restored) return;
      restored = true;
      restoreExtFrames();
      restoreFilledNodes();
      return;
    }
    restored = false;

    // 全量遍历很贵，只有在需要时才扫影子根；普通 iframe 每轮都查
    const now = Date.now();
    const withShadow = now - shadowScanAt > 10000;
    if (withShadow) shadowScanAt = now;

    for (const f of collectIframes(withShadow)) {
      const src = f.src || '';
      if (ALLOW_SRC.test(src)) continue;

      if (!EXT_SRC.test(src)) {
        // 非 huya 域名的广告位（腾讯广告联盟、带货落地页这类）认不出来源，
        // 改用屏幕几何判断：中心点落在播放器矩形里、尺寸像广告位就处理。
        // 不能只靠 closest() —— 虎牙会把它挂到 body 下的浮层容器里，
        // DOM 父子关系断了，但视觉上它仍然盖在播放器上。
        const b = f.getBoundingClientRect();
        if (b.width < 120 || b.height < 80) continue;
        // 别把播放器本体当成广告：有的房间正片是 iframe 实现的，
        // 尺寸接近整个播放区的一律放过。
        const pb = playerRect();
        if (pb && b.width > pb.width * 0.85 && b.height > pb.height * 0.85) continue;
        if (!inPlayer(f) && !coversPlayer(f)) continue;
      }

      suppressFrame(f, src);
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
      el.dataset.hyPanel = '1';
      stats.goods += 1;
      killed.push({
        where: 'corner',
        id: el.id || null,
        cls: typeof el.className === 'string' ? el.className : null,
        box: [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)],
        bg: (cs.backgroundImage || '').slice(0, 60),
      });
      log('已移除角标推广', stats.goods);
    }
  }

  // ---------- 最后一道兜底：播放器右半区的广告浮层 ----------
  // 「主播优选」这种面板最麻烦的地方是：它可能是一个普通 DOM 浮层（不是 iframe），
  // 也不在 #player-ext-wrap 里，容器类名还是随机哈希，选择器全认不出来。
  // 剩下的稳定特征只有三样：位置（播放器右半区、底栏上方）、尺寸、以及自带的广告文案。
  const AD_TEXT = /主播优选|微粒贷|立即下载|立即领取|立即购买|限时秒杀|进入小程序|了解更多|广告/i;
  const AD_IMG = /gdtimg|adsmind|gdt\.qq|e\.qq\.com\/ad|\/adx\/|\/adserver\/|ssp\./i;
  const PANEL_KEEP = /danmu|barrage|gift|chat|watermark|ctrl|loading|avatar|follow|guard|noble|rank|replay|guess|interact|share|report|pixelate|video-ai/i;
  const PANEL_KEEP_IDS = [
    'hy-video',
    'player-video',
    'player-wrap',
    'videoContainer',
    'J_playerMain',
    'liveRoomObj',
    'danmuwrap',
    'player-mouse-event-wrap',
    'player-watermark',
    'hy-watermark',
    'player-gift-wrap',
    'player-ctrl-wrap',
    'video-pixelate-box',
    'player-loading',
  ];

  let panelCheckAt = 0;

  function killRightPanelAds() {
    if (!opts.hideGoods) return;
    const now = Date.now();
    if (now - panelCheckAt < 1200) return;
    panelCheckAt = now;

    const player = document.querySelector('#J_playerMain');
    if (!player) return;
    const pb = player.getBoundingClientRect();
    if (!pb.width) return;

    const giftEl = document.querySelector('#player-gift-wrap');
    const giftTop = giftEl ? giftEl.getBoundingClientRect().top : Infinity;

    for (const el of player.querySelectorAll('div, section, aside')) {
      const b = el.getBoundingClientRect();
      if (b.width < 160 || b.width > 800) continue;
      if (b.height < 110 || b.height > 600) continue;
      if (b.x - pb.x < pb.width * 0.4) continue;
      if (b.bottom > giftTop + 4) continue;

      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;

      if (PANEL_KEEP_IDS.includes(el.id)) continue;
      const cls = typeof el.className === 'string' ? el.className : '';
      if (PANEL_KEEP.test(el.id || '') || PANEL_KEEP.test(cls)) continue;
      if (el.querySelector('#hy-video, #danmuwrap, #player-ctrl-wrap, #player-gift-wrap')) continue;
      if (
        el.closest(
          '#danmuwrap, #player-ctrl-wrap, #player-gift-wrap, #player-loading, .pre-ab-new-wrap, #pre-ab-video, [id^="player-ext-wrap"]'
        )
      )
        continue;

      // 光靠尺寸会误伤空壳容器，必须真带广告内容：广告文案，或者广告素材域名
      const text = (el.innerText || '').slice(0, 400);
      let hit = AD_TEXT.test(text) ? 'text' : '';
      if (!hit) {
        for (const m of el.querySelectorAll('img, source, video')) {
          if (AD_IMG.test(m.src || m.currentSrc || '')) {
            hit = 'img';
            break;
          }
        }
      }
      if (!hit) continue;

      // 至少得有一块像样的画面，避免把纯文字提示条当广告
      let bigMedia = false;
      for (const m of el.querySelectorAll('img, video, canvas')) {
        const mb = m.getBoundingClientRect();
        if (mb.width >= 90 && mb.height >= 60) {
          bigMedia = true;
          break;
        }
      }
      if (!bigMedia && !(cs.backgroundImage && cs.backgroundImage !== 'none')) continue;

      el.style.setProperty('display', 'none', 'important');
      el.dataset.hyPanel = '1';
      stats.goods += 1;
      killed.push({
        where: 'rightPanel',
        by: hit,
        id: el.id || null,
        cls: cls.slice(0, 60) || null,
        box: [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)],
        text: text.replace(/\s+/g, ' ').slice(0, 40),
      });
      log('已移除播放器浮层广告', stats.goods);
      toast('已关闭播放器广告');
    }
  }

  // ---------- 兜底：按屏幕坐标抓贴在播放器上的广告 ----------
  // 走到这一步说明前面的选择器、来源域名、DOM 父子关系全都失效了。
  // 真实场景里「主播优选 / 微粒贷」这张卡片就属于这类：它既不挂 #player-ext-wrap，
  // 也可能挂在 body 下的浮层容器里用 fixed 定位，靠 closest() 一路都找不到。
  // 唯一还成立的事实是——它盖在播放器上。所以直接按坐标采样：
  // elementsFromPoint 拿到该点最顶层的元素链，命中文案或广告 iframe 就清掉。
  let probeAt = 0;

  function probePointerAds() {
    if (!opts.hideGoods) return;
    const now = Date.now();
    if (now - probeAt < 1200) return;
    probeAt = now;

    const pb = playerRect();
    if (!pb || pb.width < 300 || pb.height < 150) return;

    // 采样点铺在播放器右半区：广告都是贴右边挂的，左边留给画面不碰
    const xs = [0.55, 0.7, 0.85, 0.95];
    const ys = [0.2, 0.4, 0.6, 0.8];
    const seen = new Set();
    let hit = 0;

    for (const fx of xs) {
      for (const fy of ys) {
        const px = pb.x + pb.width * fx;
        const py = pb.y + pb.height * fy;
        let stack;
        try {
          stack = document.elementsFromPoint(px, py);
        } catch (e) {
          continue;
        }
        for (const el of stack) {
          if (!el || seen.has(el) || el === document.body || el === document.documentElement) continue;
          seen.add(el);

          // 情况一：广告位是跨域 iframe，读不到里面文字，只能看尺寸和位置
          if (el.tagName === 'IFRAME') {
            const src = el.src || '';
            if (ALLOW_SRC.test(src)) continue;
            const b = el.getBoundingClientRect();
            if (b.width < 120 || b.height < 80) continue;
            // 尺寸接近整个播放区的不动：那可能是正片播放器本身
            if (b.width > pb.width * 0.7 && b.height > pb.height * 0.7) continue;
            suppressFrame(el, src);
            hit += 1;
            break;
          }

          // 情况二：同源 DOM 卡片，直接按文案认
          // shadow root 里的广告，elementsFromPoint 只会返回宿主，
          // 文字在影子树里，host.textContent 是空的，得单独读一次。
          let text = (el.textContent || '').slice(0, 300);
          if (!text && el.shadowRoot) text = (el.shadowRoot.textContent || '').slice(0, 300);

          if (!AD_TEXT.test(text)) {
            // 认不出文案的广告（纯图片素材、广点通信息流、canvas 渲染的）走严格模式：
            // 播放器右半区里一块「有画面内容」的浮层就足以判定。
            // 微信/小程序/支付 SDK 已经在 iframe 分支排除，正常控件高度都在 80 以下。
            if (!opts.strictClean) continue;
            const sbb = el.getBoundingClientRect();
            if (sbb.width < 120 || sbb.width > 420) continue;
            if (sbb.height < 80 || sbb.height > 420) continue;
            if (sbb.x - pb.x < pb.width * 0.45) continue; // 只看右半区
            const cxx = sbb.x + sbb.width / 2;
            const cyy = sbb.y + sbb.height / 2;
            if (cxx < pb.x || cxx > pb.x + pb.width) continue;
            if (cyy < pb.y || cyy > pb.y + pb.height) continue;
            // 必须真的像一块广告：有图片 / canvas / video / 背景图
            const cs2 = getComputedStyle(el);
            const hasMedia =
              el.tagName === 'IMG' ||
              el.tagName === 'CANVAS' ||
              el.tagName === 'VIDEO' ||
              !!el.querySelector('img, canvas, video, picture') ||
              (cs2.backgroundImage && cs2.backgroundImage !== 'none');
            if (!hasMedia) continue;
            // 弹幕层、播放器外壳这类大块不动
            if (el.querySelector('#hy-video') || el.id === 'player-wrap' || el.id === 'player-video') continue;
            if (sbb.width > pb.width * 0.7 && sbb.height > pb.height * 0.7) continue;
            text = '[strict]';
          }
          const b = el.getBoundingClientRect();
          if (b.width < 120 || b.width > 780) continue;
          if (b.height < 80 || b.height > 640) continue;

          // 命中的可能只是卡片里的标题，往上找到卡片容器那一层再整块摘
          let target = el;
          let node = el;
          for (let i = 0; i < 4; i++) {
            const p = node.parentElement;
            if (!p || p === document.body || p === document.documentElement) break;
            const pbx = p.getBoundingClientRect();
            if (pbx.width > 820 || pbx.height > 700) break;
            if (pbx.width < 120 || pbx.height < 80) break;
            target = p;
            node = p;
          }

          // 已经是播放器本体或它的直接容器，说明判断错了，别动
          if (target.id && PLAYER_IDS.includes(target.id)) continue;
          // 尺寸接近整个播放器的也不动，那多半是弹幕层或播放器外壳
          const tb = target.getBoundingClientRect();
          if (tb.width > pb.width * 0.9 && tb.height > pb.height * 0.9) continue;

          // 用户要的是「真去掉」，不是「藏起来」：节点留在 DOM 里，
          // 虎牙下一轮用内联样式翻回可见就是又一块黑，等于没修。
          target.style.setProperty('display', 'none', 'important');
          target.dataset.hyPanel = '1';
          try {
            target.remove();
          } catch (e) {
            /* 已不在 */
          }
          stats.goods += 1;
          if (killed.length < 40) {
            killed.push({
              where: 'pointer',
              by: text === '[strict]' ? 'strict' : 'text',
              id: target.id || null,
              cls: String(target.className || '').slice(0, 50),
              box: [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)],
              text: text.replace(/\s+/g, ' ').slice(0, 40),
            });
          }
          log('已清掉贴边广告卡片', stats.goods);
          toast('已移除带货广告');
          hit += 1;
          break;
        }
        if (hit) break;
      }
      if (hit) break;
    }
  }

  // ---------- 兜底：广告清掉后把播放区拉回全宽 ----------
  // 「主播优选」同屏广告打开时，虎牙会把直播画面让出右侧约 45% 给商品栏：
  // 商品栏的宽度是写死在布局里的（video 或它某一层父节点的 width / flex-basis），
  // 所以把 iframe 和外壳藏掉之后，广告是不显示了，但画面还缩在左边、右边留一块黑。
  // 这里按几何关系自愈：只要播放区没铺满，就把中间那几层重新拉满，并摘掉空掉的广告壳。
  let sizeCheckAt = 0;
  let resizeAt = 0;
  let resizeCounted = false;

  function stageNode() {
    return document.querySelector('#J_playerMain') || document.querySelector('#videoContainer');
  }

  function restorePlayerSize() {
    if (!opts.hideGoods) return;
    const now = Date.now();
    if (now - sizeCheckAt < 800) return;
    sizeCheckAt = now;

    const stage = stageNode();
    const frame = document.querySelector('#player-video');
    if (!stage || !frame) return;

    // 先把「藏过但还挂在 DOM 上」的广告壳真正摘掉。
    // display:none 只是不显示，节点和它占的 flex 位置还在；虎牙一旦用内联样式
    // 翻回可见，画面立刻又被挤窄。用户看到的「只是隐藏了、画面还小」就是这个。
    // 标记是我们自己打的，不存在误伤别人的可能，所以不再做几何复核 ——
    // 而且节点被隐藏后 rect 已经是 0，coversPlayer 也判断不出来了。
    for (const s of document.querySelectorAll('[data-hy-shelf], [data-hy-panel]')) {
      if (!s.isConnected) continue;
      try {
        s.remove();
      } catch (e) {
        /* 已不在 */
      }
    }

    const sb = stage.getBoundingClientRect();
    const fb = frame.getBoundingClientRect();
    // 播放器还没布局、或者被切成了小窗/浮窗预览，都不是我们要管的情况
    if (sb.width < 400 || sb.height < 200 || fb.width < 100) return;

    const fill = fb.width / sb.width;
    // 分栏时虎牙是等比缩的：宽 55%、高也跟着降到 55%。
    // 只把宽度拉回来、高度留在原地的结果就是画面被压成一条（两边大片黑边），
    // 看起来依然是"变小了"。所以高度也要一起判。
    const ar = fb.height > 0 ? fb.width / fb.height : 0;
    const arOk = ar >= 1.55 && ar <= 2.0; // 播放区恒为 16:9
    if (fill > 0.9 && arOk) return; // 宽度和比例都对，正常

    // 从播放区往上，把「比舞台窄」的每一层都拉回全宽。
    // 分栏边界不一定在哪一层：可能是 #player-video 自己设了 width:55%，
    // 也可能是它外面套了个 flex 子项，只能逐层比较几何宽度找出来。
    const chain = [];
    let node = frame;
    let guard = 0;
    while (node && node !== stage && guard++ < 9) {
      chain.push(node);
      node = node.parentElement;
    }

    let touched = 0;
    for (const el of chain) {
      const b = el.getBoundingClientRect();
      if (b.width >= sb.width - 4) continue;

      // 同层里已经空掉的广告壳（我们藏过、但节点还占着 flex 位置）直接摘走，
      // 留着 display:none 虽然不占位，但它一旦被虎牙翻回可见就又是一块黑。
      const parent = el.parentElement;
      if (parent) {
        for (const sib of [...parent.children]) {
          if (sib === el) continue;
          const isAds =
            sib.dataset.hyShelf === '1' ||
            sib.dataset.hyPanel === '1' ||
            sib.dataset.hyHidden === '1' ||
            (sib.id && /^player-ext-wrap/.test(sib.id)) ||
            !!sib.querySelector('iframe[src*="ext.huya.com"], iframe[src*="ext-web-sub-frame"]');
          if (!isAds) continue;
          try {
            sib.remove();
          } catch (e) {
            /* 已不在 DOM */
          }
        }
      }

      el.style.setProperty('width', '100%', 'important');
      el.style.setProperty('max-width', 'none', 'important');
      el.style.setProperty('min-width', '0', 'important');
      // 如果这层是 flex 子项，宽度够了也可能被 flex-basis 卡住
      const cs = getComputedStyle(el);
      if (cs.flexGrow !== 'none' || cs.flexBasis !== 'auto') {
        el.style.setProperty('flex', '1 1 auto', 'important');
      }
      el.dataset.hyFill = '1';
      touched += 1;
    }

    const live = document.querySelector('#hy-video');
    for (const v of [frame, live]) {
      if (!v) continue;
      v.style.setProperty('width', '100%', 'important');
    }

    // 高度单独修：#player-wrap / #player-video 就是视频区本体（不含底栏），
    // 分栏时它们的高度被按 55% 缩过，宽度拉回来后必须按 16:9 把高度补足，
    // 否则 object-fit:contain 会把画面缩在中间、上下都是黑边。
    let heightFixed = 0;
    // 注意这里必须重新量一次：上面刚把宽度拉满，比例往往就是在这时候崩的
    // （宽回到 100% 但高度还停在分栏时的小尺寸）。用旧的测量值会漏掉这种情况。
    const fb2 = frame.getBoundingClientRect();
    const ar2 = fb2.height > 0 ? fb2.width / fb2.height : 0;
    if (ar2 < 1.55 || ar2 > 2.0) {
      for (const sel of ['#player-wrap', '#player-video']) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const b = el.getBoundingClientRect();
        if (b.width < 100 || b.height < 1) continue;
        const elAr = b.width / b.height;
        if (elAr >= 1.55 && elAr <= 2.0) continue; // 这层比例已经对了
        el.style.setProperty('height', Math.round((b.width * 9) / 16) + 'px', 'important');
        el.dataset.hyFill = '1';
        heightFixed += 1;
      }
      const live2 = document.querySelector('#hy-video');
      if (live2) live2.style.setProperty('height', '100%', 'important');
    }

    if (!touched && !heightFixed) return;

    // 虎牙内部的播放器尺寸是自己算的，光改 CSS 它不重算，得喂一次 resize
    if (now - resizeAt > 1500) {
      resizeAt = now;
      try {
        window.dispatchEvent(new Event('resize'));
        window.dispatchEvent(new Event('orientationchange'));
      } catch (e) {
        /* 忽略 */
      }
    }

    stats.resized = (stats.resized || 0) + 1;
    if (!resizeCounted) {
      resizeCounted = true;
      bump('resized');
    }
    if (killed.length < 40) {
      killed.push({
        where: 'restoreSize',
        fill: +fill.toFixed(2),
        stage: Math.round(sb.width),
        layers: chain.filter((n) => n.dataset && n.dataset.hyFill === '1').map((n) => n.id || String(n.className).slice(0, 24)),
      });
    }
    log(`播放区被广告挤窄（${Math.round(fill * 100)}%），已拉回全宽`, stats.resized);
  }

  // 开关关闭或换房间时把我们改过的宽度还原，避免影响虎牙自己的布局逻辑
  function restoreFilledNodes() {
    for (const el of document.querySelectorAll('[data-hy-fill]')) {
      for (const p of ['width', 'max-width', 'min-width', 'flex', 'height']) {
        el.style.removeProperty(p);
      }
      delete el.dataset.hyFill;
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
    killRightPanelAds();
    probePointerAds();
    restorePlayerSize();
  }

  let lastHref = '';
  function onNavigate() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    stats.rooms += 1;
    adWrapSince = 0;
    orphanSince = 0;
    sizeCheckAt = 0;
    resizeCounted = false;
    restoreFilledNodes();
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
          // 虎牙用内联 !important 打开广告位时，DOM 会立刻触发一次变更。
          // 在这里马上压回去，比等下一轮 tick（250ms）快得多，基本不会露出画面。
          sweepExtFrames();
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

    log('已启用 v1.4.3');
  }

  boot();
})();
