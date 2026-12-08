// 證交所、櫃買中心共用的 JSON 抓取（data/twse、data/tpex）：失敗重試，最後的錯誤訊息要看得出是哪一種失敗
//   逾時／連線失敗／HTTP 403、429（被擋或限流）／回了 HTML（擋人頁面或網站改版）／格式不是 JSON
//   以前只有「HTTP 403」或「The operation was aborted due to timeout」，分不出是被擋、慢還是改版（xixisuan PLAN #53）
//   const data = await getJson(url, { timeoutMs: 60_000 });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** HTML 或文字內容的前幾個字（去掉標籤、空白壓成一格），放進錯誤訊息方便判斷是哪一種頁面 */
export function snippet(text, max = 80) {
  const s = String(text ?? '');
  const title = s.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  const plain = (title ?? s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > max ? `${plain.slice(0, max)}…` : plain;
}

const looksLikeHtml = (text, contentType = '') => /html/i.test(contentType) || /^\s*</.test(text);

/** HTTP 狀態碼不是 2xx 時的說明 */
export function httpReason(status, text = '', contentType = '') {
  const label =
    status === 403 ? '被拒絕，可能擋了這個 IP'
    : status === 429 ? '請求太頻繁，被限流'
    : status === 404 ? '找不到，網址可能改了'
    : status >= 500 ? '對方伺服器錯誤'
    : '';
  const body = text && looksLikeHtml(text, contentType) ? snippet(text) : '';
  return `HTTP ${status}${label ? ` ${label}` : ''}${body ? `（頁面：${body}）` : ''}`;
}

/** 狀態碼 2xx、但內容不是 JSON 時的說明 */
export function notJsonReason(text, contentType = '') {
  if (!String(text ?? '').trim()) return '回了空白內容';
  if (looksLikeHtml(text, contentType)) return `回了 HTML 不是 JSON，可能是擋人頁面或網站改版（頁面：${snippet(text)}）`;
  return `內容不是 JSON，格式可能改了（開頭：${snippet(text, 40)}）`;
}

/** fetch 丟出的錯誤 → 一句說明（逾時、連線失敗，或是上面 httpReason／notJsonReason 已經寫好的） */
export function describeError(err, timeoutMs) {
  if (err?.reason) return err.reason;
  const code = err?.cause?.code;
  if (err?.name === 'TimeoutError' || /timeout|timed out|aborted/i.test(err?.message ?? '')) {
    return timeoutMs ? `逾時（等了 ${Math.round(timeoutMs / 1000)} 秒）` : '逾時';
  }
  if (code === 'UND_ERR_CONNECT_TIMEOUT') return '連線逾時（連不上對方）';
  if (code) return `連線失敗（${code}）`;
  return err?.message ?? String(err);
}

/** 每次失敗的原因合成一句：都一樣就寫「3 次都…」，不一樣就依序列出 */
export function summarizeReasons(reasons) {
  if (!reasons.length) return '';
  if (reasons.every((r) => r === reasons[0])) return reasons.length > 1 ? `${reasons.length} 次都${reasons[0]}` : reasons[0];
  return reasons.map((r, i) => `第 ${i + 1} 次${r}`).join('；');
}

/**
 * 抓 JSON，失敗重試；全部失敗時丟出「網址: 每次的原因」
 * @param {string} url
 * @param {{ timeoutMs?: number, tries?: number, retryDelayMs?: number, headers?: Record<string,string> }} [opts]
 */
export async function getJson(url, { timeoutMs = 60_000, tries = 3, retryDelayMs = 3000, headers = { 'User-Agent': 'Mozilla/5.0' } } = {}) {
  const reasons = [];
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      const text = await res.text();
      const type = res.headers?.get?.('content-type') ?? '';
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { reason: httpReason(res.status, text, type) });
      try {
        return JSON.parse(text);
      } catch {
        throw Object.assign(new Error('not json'), { reason: notJsonReason(text, type) });
      }
    } catch (err) {
      reasons.push(describeError(err, timeoutMs));
      if (i < tries - 1) await sleep(retryDelayMs);
    }
  }
  throw new Error(`${url}: ${summarizeReasons(reasons)}`);
}

/** 回應應該是陣列（OpenAPI 的列表），不是的話就是格式改了 */
export function expectArray(data, what) {
  if (Array.isArray(data)) return data;
  throw new Error(`${what} 回應不是列表，格式可能改了（拿到 ${data === null ? 'null' : typeof data}${data && typeof data === 'object' ? `，欄位 ${Object.keys(data).slice(0, 5).join('、')}` : ''}）`);
}
