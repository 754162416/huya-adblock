import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const OUT = 'C:/Users/hasee/WorkBuddy/2026-12-06-16-53-55/huya-adblock/icons';
mkdirSync(OUT, { recursive: true });

const svg = (size) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="28" fill="#FF9D00"/>
  <path d="M64 20 L102 34 V64 C102 86 86 100 64 108 C42 100 26 86 26 64 V34 Z" fill="#fff"/>
  <path d="M54 46 L86 64 L54 82 Z" fill="#FF9D00"/>
</svg>`;

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const page = await browser.newPage({ deviceScaleFactor: 1 });

for (const size of [16, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>html,body{margin:0;padding:0;background:transparent}svg{display:block}</style>${svg(size)}`
  );
  await page.screenshot({
    path: `${OUT}/icon${size}.png`,
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size },
  });
  console.log('wrote', `icon${size}.png`);
}

await browser.close();
