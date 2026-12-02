// 圖卡繪製：把 post.slides（資料）畫成 1080×1350 PNG（IG 建議的 4:5 直式）。
//
// 版型（slide.type）：
//   cover  { kicker, title（\n 換行）, subtitle, note }
//   list   { header, page, pages, footnote, columns: [{ label, width, align? }], rows: Cell[][] }
//   cta    { lines: string[] }                         下方顯示網址與 brand.disclaimer
// Cell：字串，或 { text, sub?, size?=40, weight?=700, tone?='ink'|'muted'|'brand', subSize?=24 }
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import jpeg from 'jpeg-js';
import { FONTS_DIR } from '../env.mjs';
import { slideFile } from '../post/index.mjs';

export const W = 1080;
export const H = 1350;

export const DEFAULT_COLORS = {
  bg: '#0d3b35', // 封面／結尾底色
  bgSoft: '#14524a', // 清單裡強調的數字
  paper: '#f6f4ee', // 清單頁底色、封面文字
  ink: '#1c2430',
  muted: '#6b7280',
  accent: '#f2b84b', // 封面小標、網址按鈕
  line: '#e3ded2',
  coverSub: '#cfe3df',
  coverNote: '#9cc3bc',
};

let fontsPromise;
export function loadFonts() {
  fontsPromise ??= Promise.all(
    [['Regular', 400], ['Bold', 700], ['Black', 900]].map(async ([name, weight]) => ({
      name: 'Noto Sans TC', weight, style: 'normal',
      data: await readFile(path.join(FONTS_DIR, `NotoSansTC-${name}.otf`)),
    })),
  );
  return fontsPromise;
}

/** satori 元素：多個子元素的 div 必須明確 display:flex，所以預設就給 */
export const h = (style, ...children) => ({
  type: 'div',
  props: { style: { display: 'flex', ...style }, children: children.flat().filter((c) => c != null && c !== false) },
});

/** 任意 satori 樹 → PNG Buffer */
export async function renderPng(tree, width = W, height = H) {
  return (await rasterize(tree, width, height)).asPng();
}

/** 任意 satori 樹 → JPEG Buffer（Instagram API 只接受 JPEG） */
export async function renderJpeg(tree, width = W, height = H, quality = 90) {
  const img = await rasterize(tree, width, height);
  return Buffer.from(jpeg.encode({ data: img.pixels, width: img.width, height: img.height }, quality).data);
}

async function rasterize(tree, width, height) {
  const svg = await satori(tree, { width, height, fonts: await loadFonts() });
  return new Resvg(svg, { fitTo: { mode: 'width', value: width }, background: '#ffffff' }).render();
}

const host = (site) => new URL(site).host;

function cover(s, brand, C) {
  return h(
    { width: W, height: H, background: C.bg, color: C.paper, flexDirection: 'column', padding: 90, fontFamily: 'Noto Sans TC' },
    h({ fontSize: 36, color: C.accent, fontWeight: 700, letterSpacing: 2 }, s.kicker),
    h({ flexDirection: 'column', marginTop: 'auto', marginBottom: 'auto' },
      h({ fontSize: 112, fontWeight: 900, lineHeight: 1.15, flexDirection: 'column' }, ...s.title.split('\n').map((t) => h({}, t))),
      s.subtitle && h({ fontSize: 44, marginTop: 40, color: C.coverSub, lineHeight: 1.5 }, s.subtitle),
    ),
    h({ justifyContent: 'space-between', alignItems: 'flex-end', fontSize: 30, color: C.coverNote },
      h({}, s.note ?? ''),
      h({ fontWeight: 700, color: C.paper }, brand.name),
    ),
  );
}

function cell(c, C) {
  if (typeof c === 'string' || typeof c === 'number') c = { text: String(c) };
  const color = { ink: C.ink, muted: C.muted, brand: C.bgSoft }[c.tone ?? 'ink'];
  const main = h({ fontSize: c.size ?? 40, fontWeight: c.weight ?? 700, color }, c.text);
  return c.sub == null ? main : h({ flexDirection: 'column' }, main, h({ fontSize: c.subSize ?? 24, color: C.muted }, c.sub));
}

function list(s, brand, C) {
  const align = (col) => (col.align === 'right' ? 'flex-end' : 'flex-start');
  return h(
    { width: W, height: H, background: C.paper, color: C.ink, flexDirection: 'column', padding: '80px 72px', fontFamily: 'Noto Sans TC' },
    h({ justifyContent: 'space-between', alignItems: 'center', marginBottom: 36 },
      h({ fontSize: 52, fontWeight: 900 }, s.header),
      s.pages > 1 && h({ fontSize: 30, color: C.muted }, `${s.page} / ${s.pages}`),
    ),
    h({ fontSize: 26, color: C.muted, paddingBottom: 14, borderBottom: `3px solid ${C.ink}` },
      ...s.columns.map((col) => h({ width: col.width, justifyContent: align(col) }, col.label)),
    ),
    ...s.rows.map((r) =>
      h({ alignItems: 'center', minHeight: 116, borderBottom: `2px solid ${C.line}` },
        ...r.map((c, i) => h({ width: s.columns[i].width, justifyContent: align(s.columns[i]) }, cell(c, C))),
      ),
    ),
    h({ marginTop: 'auto', justifyContent: 'space-between', fontSize: 24, color: C.muted },
      h({}, s.footnote ?? ''),
      h({ fontWeight: 700, color: C.bg }, brand.name),
    ),
  );
}

function cta(s, brand, C) {
  return h(
    { width: W, height: H, background: C.bg, color: C.paper, flexDirection: 'column', padding: 90, fontFamily: 'Noto Sans TC' },
    h({ marginTop: 'auto', fontSize: 72, fontWeight: 900, lineHeight: 1.3, flexDirection: 'column' }, ...s.lines.map((t) => h({}, t))),
    h({ marginTop: 56, fontSize: 44, fontWeight: 700, color: C.bg, background: C.accent, padding: '20px 36px', borderRadius: 16, alignSelf: 'flex-start' }, host(brand.site)),
    h({ marginTop: 'auto', fontSize: 26, color: C.coverNote, lineHeight: 1.6 }, brand.disclaimer ?? ''),
  );
}

export const LAYOUTS = { cover, list, cta };

export const colorsOf = (brand) => ({ ...DEFAULT_COLORS, ...brand?.colors });

/**
 * 檢查用的版面量測：satori 在固定高度下超出的部分會直接裁掉、沒字型的字畫成空白，都不會報錯。
 * 這裡把根節點的 height 換成 minHeight、只給寬度，讓 satori 自己算出內容實際要多高，
 * 同時收集每個節點的框（onNodeDetected）和字型裡沒有的字（loadAdditionalAsset，回傳空陣列＝不補字型）。
 * @returns {Promise<{ height: number, nodes: {left:number,top:number,width:number,height:number,text?:string}[], missing: string[] }>}
 */
export async function measureTree(tree, width = W) {
  const { height: fixed, ...style } = tree.props.style ?? {};
  const root = { ...tree, props: { ...tree.props, style: fixed == null ? style : { ...style, minHeight: fixed } } };
  const nodes = [];
  const missing = new Set();
  const svg = await satori(root, {
    width,
    fonts: await loadFonts(),
    onNodeDetected: (n) => nodes.push({ left: n.left, top: n.top, width: n.width, height: n.height, text: n.textContent }),
    loadAdditionalAsset: async (_code, segment) => {
      missing.add(segment);
      return [];
    },
  });
  const height = Number(svg.match(/<svg[^>]*?\sheight="([\d.]+)"/)?.[1]);
  return { height, nodes, missing: [...missing] };
}

/**
 * 純函式：量測結果 → 問題清單（空陣列＝沒問題）。容許 1px 的小數誤差
 * - 總高度超過 height（例如清單列太多、頁尾換行）
 * - 有節點右緣超出 width（例如欄寬加總太寬、長英文字不會換行）
 * - 有字型裡沒有的字（emoji、罕用字）
 */
export function fitIssues({ height: actual, nodes = [], missing = [] }, { width = W, height = H } = {}) {
  const issues = [];
  if (actual > height + 1) issues.push(`內容高 ${Math.round(actual)}px，超出 ${height}px（多 ${Math.round(actual - height)}px，會被裁掉）`);
  const wide = nodes.filter((n) => n.left + n.width > width + 1);
  if (wide.length) {
    const n = wide.reduce((a, b) => (b.left + b.width > a.left + a.width ? b : a));
    issues.push(`有 ${wide.length} 個元素超出右邊界（最多到 ${Math.round(n.left + n.width)}px${n.text ? `，「${n.text.slice(0, 20)}」` : ''}）`);
  }
  if (missing.length) issues.push(`字型沒有這些字，會畫成空白：${missing.join(' ')}`);
  return issues;
}

/**
 * 把 post.slides 每一張都量一次（不輸出圖），回傳 [{ index, type, issues }]，只列有問題的；全部正常回傳空陣列。
 * 不影響 renderSlides()，給測試或發文前檢查用
 */
export async function checkSlides(post) {
  const C = colorsOf(post.brand);
  const out = [];
  for (const [i, s] of post.slides.entries()) {
    const layout = LAYOUTS[s.type];
    if (!layout) throw new Error(`未知的圖卡版型：${s.type}`);
    const issues = fitIssues(await measureTree(layout(s, post.brand, C)));
    if (issues.length) out.push({ index: i + 1, type: s.type, issues });
  }
  return out;
}

/**
 * 把 post.slides 全部畫成 dir/01.png、02.png…（format: 'jpeg' 則為 01.jpg…），回傳檔名清單
 * @param {{ format?: 'png'|'jpeg' }} [opts]
 */
export async function renderSlides(post, dir, { format = 'png' } = {}) {
  await mkdir(dir, { recursive: true });
  const C = colorsOf(post.brand);
  const files = [];
  for (const [i, s] of post.slides.entries()) {
    const layout = LAYOUTS[s.type];
    if (!layout) throw new Error(`未知的圖卡版型：${s.type}`);
    const tree = layout(s, post.brand, C);
    const file = format === 'jpeg' ? slideFile(i).replace(/\.png$/, '.jpg') : slideFile(i);
    await writeFile(path.join(dir, file), format === 'jpeg' ? await renderJpeg(tree) : await renderPng(tree));
    files.push(file);
  }
  return files;
}
