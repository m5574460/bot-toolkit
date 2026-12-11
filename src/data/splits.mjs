// ETF 分割（反分割）：分割前的每股配息要除以比率，才能跟分割後的股價、配息放在一起比。
// 沒調整的話，歷年配息圖會像配息砍了七、八成；分割後一年內的近 12 月殖利率會用分割前的金額 ÷ 分割後的股價，嚴重高估。
// 來源：證交所「ETF 分割（反分割）恢復買賣參考價格」TWTCAU，比率＝停止買賣前收盤價 ÷ 恢復買賣參考價。
// 目前是固定清單（只列有配息的 ETF）；之後改成每天自動抓 TWTCAU，抓不到時沿用這份。

/** @type {{ code: string, date: string, ratio: number }[]} date＝恢復買賣日期；ratio＞1 是分割（1 拆 N），＜1 是反分割 */
export const ETF_SPLITS = [
  { code: '0050', date: '2025-06-18', ratio: 4 },
  { code: '0052', date: '2025-11-26', ratio: 7 },
];

export const splitsFor = (code, splits = ETF_SPLITS) => splits.filter((s) => s.code === code);

// 疑似分割未登錄：收盤價跳到前一筆的 2～10 倍（或 1/2～1/10）、而且很接近整數倍 → 多半是分割，不是漲跌
// 3:2 這類分數比率不偵測（單日大跌也可能剛好落在 1.5 附近，誤報比漏報麻煩）
const MAX_RATIO = 10;
const TOLERANCE = 0.1;

/** 前一筆 ÷ 最新一筆（分割＝N、反分割＝1/N）接近整數倍就回傳那個比率，不像就回傳 null */
export function splitRatioOf(prev, latest) {
  if (!(prev > 0) || !(latest > 0)) return null;
  const r = prev / latest;
  const big = r >= 1 ? r : 1 / r;
  const n = Math.round(big);
  if (n < 2 || n > MAX_RATIO || Math.abs(big - n) / n > TOLERANCE) return null;
  return r >= 1 ? n : 1 / n;
}

/**
 * 用每天累積的收盤價找「價格斷層但分割表沒登錄」的 ETF，只通知、不會自動改 ETF_SPLITS
 * 比的是最新一筆和「前一筆有資料的收盤」（分割會停止買賣好幾天，不能只看前一個交易日）
 * @param {Record<string, Record<string, number>>} closes { 代號: { 收盤日: 收盤價 } }
 * @param {{ code: string, date: string, ratio: number }[]} [splits] 已登錄的分割（兩筆收盤之間有登錄就不報）
 * @returns {{ code: string, date: string, prevDate: string, ratio: number, prev: number, latest: number }[]}
 */
export function detectSplitGaps(closes, splits = ETF_SPLITS) {
  const out = [];
  for (const [code, days] of Object.entries(closes ?? {})) {
    const dates = Object.keys(days).sort();
    if (dates.length < 2) continue;
    const [prevDate, date] = dates.slice(-2);
    const ratio = splitRatioOf(days[prevDate], days[date]);
    if (ratio == null) continue;
    if (splitsFor(code, splits).some((s) => s.date > prevDate && s.date <= date)) continue;
    out.push({ code, date, prevDate, ratio, prev: days[prevDate], latest: days[date] });
  }
  return out;
}

/**
 * 把除息日早於恢復買賣日期的配息除以比率（多次分割會連乘）。原本公告的金額留在 rawAmount。
 * @param {{ exDate: string, amount: number|null }[]} dividends
 * @param {{ date: string, ratio: number }[]} splits 同一檔 ETF 的分割紀錄
 * @returns {{ dividends: object[], applied: { date: string, ratio: number }[] }} applied＝真的有調整到配息的分割
 */
export function applySplits(dividends, splits) {
  const applied = new Set();
  const out = dividends.map((d) => {
    const before = splits.filter((s) => d.exDate < s.date);
    if (!before.length || d.amount == null) return d;
    before.forEach((s) => applied.add(s));
    const factor = before.reduce((f, s) => f * s.ratio, 1);
    return { ...d, amount: Math.round((d.amount / factor) * 10000) / 10000, rawAmount: d.amount };
  });
  return { dividends: out, applied: splits.filter((s) => applied.has(s)).map(({ date, ratio }) => ({ date, ratio })) };
}
