import { useState, useEffect, useCallback } from "react";

const SUPABASE_URL = "https://amsplmvmhadvwgwbsdgp.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFtc3BsbXZtaGFkdndnd2JzZGdwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUyMjQwODcsImV4cCI6MjEwMDgwMDA4N30.ktU0e67kMq6kcnyVmox0165AsocIi0IyEjMREgNMMOQ";

// ---- テーマ ----
const T = {
  green: "#51682a",
  bg: "#ffffff",
  panel: "#f0f0e9",
  card: "#ffffff",
  qty: "#86956a",
  ageFresh: "#7eae53",
  ageMid: "#a09545",
  ageOld: "#e56228",
  textMain: "#51682a",
  textSub: "#86956a",
  textMuted: "#8f967c",
  border: "rgba(81,104,42,0.35)",
  softBorder: "rgba(81,104,42,0.16)",
};

// ---- Supabase REST API ----
async function sbFetch(table, options = {}) {
  const { method = "GET", body, params = "" } = options;
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
  };
  if (method === "POST") headers["Prefer"] = "return=representation";
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${params}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text);
  return text ? JSON.parse(text) : [];
}

// ---- DB行 → React state変換 ----
const toZaiko = r => ({
  id: r.id,
  name: r.name,
  qty: r.qty || "",
  buy: r.buy || 0,
  sell: r.sell || 0,
  buyDate: r.buy_date || "",
});

const toNyuka = r => ({
  id: r.id,
  name: r.name,
  qty: r.qty || "",
  date: r.date || "",
  place: r.place || "",
  buy: r.buy || 0,
});

const toKaitaku = r => ({
  id: r.id,
  title: r.title,
  memo: r.memo || "",
  url: r.url || "",
});

const toSold = r => ({
  id: r.id,
  sourceId: r.source_id,
  name: r.name,
  qty: r.qty || "",
  buy: r.buy || 0,       // 仕入原価合計
  sell: r.sell || 0,     // 売上合計
  profit: r.profit || 0,
  buyUnit: r.buy_unit || 0,   // 仕入単価
  sellUnit: r.sell_unit || 0, // 販売単価
  storeId: r.store_id || null,
  storeName: r.store_name || "",
  soldDate: r.sold_date || "",
  pieces: r.pieces || "",     // 入数（本数など）
});

const toStore = r => ({
  id: r.id,
  name: r.name,
});

const toProduct = r => ({
  id: r.id,
  name: r.name,
  sellPrice: r.sell_price || 0,
  sellUnit: r.sell_unit || "kg",
});

// ---- 数量ユーティリティ（0.01kg精度・整数演算） ----
function parseQty(qtyStr) {
  const match = String(qtyStr || "").trim().match(/^([\d.]+)(.*)$/);
  if (!match) return null;
  return { num: parseFloat(match[1]), unit: match[2].trim() };
}

function getQtyUnit(qtyStr) {
  const p = parseQty(qtyStr);
  return p ? p.unit : "";
}

// pc/個/本 などの個数単位かどうか
function isPcUnit(unit) {
  return /^(pc|個|本|枚|袋|箱|パック|ケース|玉|束|尾|匹|羽|頭)$/i.test((unit || "").trim());
}

// 単位に合わせた価格ラベル（例: ¥1,200/pc, ¥800/kg）
function priceLabel(price, unit) {
  if (!price) return "—";
  const u = isPcUnit(unit) ? (unit || "pc") : "kg";
  return `¥${Number(price).toLocaleString()}/${u}`;
}

// 整数演算（0.01単位 = 100倍）で浮動小数点誤差を排除
function toInt(numStr) {
  return Math.round(parseFloat(numStr) * 100);
}

function fromInt(n) {
  const v = n / 100;
  if (v % 1 === 0) return String(v);
  // 小数点以下の末尾ゼロを除去しつつ最大2桁
  return parseFloat(v.toFixed(2)).toString();
}

function getQtyNumber(qtyStr) {
  const match = String(qtyStr || "").trim().match(/([\d.]+)/);
  return match ? parseFloat(match[1]) || 0 : 0;
}

function subtractQty(currentQty, soldQty) {
  const current = parseQty(currentQty);
  const sold = parseQty(soldQty);
  if (!current || !sold) return currentQty;
  if (current.unit !== sold.unit) return currentQty;
  const remaining = toInt(current.num) - toInt(sold.num);
  if (remaining <= 0) return null;
  return `${fromInt(remaining)}${current.unit}`;
}

function addQty(currentQty, restoreQty) {
  const current = parseQty(currentQty);
  const restore = parseQty(restoreQty);
  if (!current || !restore) return currentQty || restoreQty;
  if (current.unit !== restore.unit) return currentQty || restore;
  const total = toInt(current.num) + toInt(restore.num);
  return `${fromInt(total)}${current.unit}`;
}

// ---- カナ/かな変換・あいまい検索 ----
function toHiragana(str) {
  return str.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
}
function toKatakana(str) {
  return str.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
}
function normalizeForSearch(str) {
  return toHiragana(str.toLowerCase());
}
function matchProduct(productName, query) {
  if (!query) return true;
  const nProduct = normalizeForSearch(productName);
  const nQuery = normalizeForSearch(query);
  return nProduct.includes(nQuery);
}

// ---- 日付ユーティリティ ----
function daysSince(dateStr) {
  if (!dateStr) return null;
  const today = new Date(); today.setHours(0,0,0,0);
  const base = new Date(dateStr); base.setHours(0,0,0,0);
  const diff = Math.round((today - base) / 86400000);
  let color = T.ageFresh;
  if (diff >= 7) color = T.ageOld;
  else if (diff >= 3) color = T.ageMid;
  let label;
  if (diff <= 0) label = "本日入荷";
  else if (diff === 1) label = "前日入荷";
  else if (diff === 2) label = "二日前";
  else if (diff === 7) label = "一週間前";
  else label = `${diff}日前`;
  return { label, color };
}

function daysLeft(dateStr) {
  if (!dateStr) return null;
  const today = new Date(); today.setHours(0,0,0,0);
  const base = new Date(dateStr); base.setHours(0,0,0,0);
  const diff = Math.round((base - today) / 86400000);
  let color = T.ageFresh, label;
  if (diff < 0) { color = T.ageOld; label = "期日超過"; }
  else if (diff === 0) { label = "今日着"; }
  else if (diff === 1) { label = "明日着"; }
  else if (diff === 2) { label = "二日後着"; }
  else if (diff <= 6) { color = T.ageMid; label = `${diff}日後着`; }
  else { color = T.textMuted; label = `${diff}日後着`; }
  return { label, color };
}

function formatDate(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric", weekday: "short" });
}

function getMonthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function isThisMonth(dateStr) {
  if (!dateStr) return false;
  return getMonthKey(new Date(dateStr)) === getMonthKey(new Date());
}

function getThisWeekRange() {
  const today = new Date(); today.setHours(0,0,0,0);
  const day = today.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(today); monday.setDate(today.getDate() + diffToMonday);
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6); sunday.setHours(23,59,59,999);
  return { monday, sunday };
}

function isThisWeek(dateStr) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  const { monday, sunday } = getThisWeekRange();
  return d >= monday && d <= sunday;
}

function isInRange(dateStr, from, to) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  if (from && d < new Date(from)) return false;
  if (to) {
    const toEnd = new Date(to); toEnd.setHours(23,59,59,999);
    if (d > toEnd) return false;
  }
  return true;
}

function calcSoldSummary(items, mode) {
  const filtered = items.filter(item => {
    if (mode === "week") return isThisWeek(item.soldDate);
    return isThisMonth(item.soldDate);
  });
  return filtered.reduce(
    (acc, item) => { acc.sales += Number(item.sell || 0); acc.profit += Number(item.profit || 0); acc.count += 1; return acc; },
    { sales: 0, profit: 0, count: 0 }
  );
}

// ---- スタイル定数 ----
const S = {
  body: {
    background: T.bg,
    minHeight: "100vh",
    fontFamily: "'Noto Sans JP', system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
    color: T.textMain,
    padding: "26px 16px 16px",
    boxSizing: "border-box",
  },
  appShell: { width: "100%", maxWidth: 520, margin: "0 auto" },
  header: {
    background: "transparent", borderBottom: "none", padding: "0 4px",
    display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20,
  },
  logoImg: { display: "block", width: 185, maxWidth: "72vw", height: "auto" },
  syncText: { fontSize: 11, fontWeight: 500, whiteSpace: "nowrap" },
  tabs: { display: "flex", gap: 4, padding: 0, marginBottom: 18 },
  tab: active => ({
    flex: "1 1 0", minWidth: 0, height: 36, padding: "0 8px", borderRadius: 999,
    border: `1px solid ${T.green}`,
    background: active ? T.green : T.card,
    color: active ? "#fff" : T.green,
    fontSize: 14, fontWeight: 400, cursor: "pointer",
    display: "flex", alignItems: "center", justifyContent: "center",
    whiteSpace: "nowrap", letterSpacing: "0.03em",
    fontFamily: "'Noto Sans JP', system-ui, sans-serif", boxSizing: "border-box",
  }),
  content: {
    background: T.panel, border: "none", margin: 0, borderRadius: 44,
    padding: "22px 18px 26px", minHeight: "calc(100vh - 150px)", boxSizing: "border-box",
  },
  sectionHead: {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    marginBottom: 21, padding: "0 16px",
  },
  sectionTitle: { fontSize: 30, fontWeight: 600, color: T.green, letterSpacing: "0.02em", lineHeight: 1.1 },
  btnAddCircle: {
    width: 25, height: 25, borderRadius: "50%", border: "none",
    background: T.green, color: "#fff", fontSize: 18, fontWeight: 400, cursor: "pointer",
    display: "flex", alignItems: "center", justifyContent: "center",
    padding: 0, lineHeight: "46px", fontFamily: "Arial, system-ui, sans-serif",
  },
  plusIcon: { display: "block", lineHeight: 1 },
  btnPrimary: {
    width: "100%", display: "inline-flex", alignItems: "center", justifyContent: "center",
    gap: 6, padding: "12px 18px", borderRadius: 999, fontSize: 15, fontWeight: 500,
    cursor: "pointer", border: "none", background: T.green, color: "#fff",
    fontFamily: "'Noto Sans JP', system-ui, sans-serif",
  },
  btnEdit: {
    width: "100%", marginTop: 12, padding: "10px 12px", borderRadius: 999,
    border: `1.5px solid ${T.softBorder}`, background: "rgba(255,255,255,0.55)",
    color: T.green, fontSize: 13, fontWeight: 500, cursor: "pointer",
    fontFamily: "'Noto Sans JP', system-ui, sans-serif",
  },
  btnDel: {
    width: "100%", marginTop: 8, padding: "10px 12px", borderRadius: 999,
    border: "1.5px solid rgba(229,98,40,0.28)", background: "rgba(229,98,40,0.08)",
    color: T.ageOld, fontSize: 13, fontWeight: 500, cursor: "pointer",
    fontFamily: "'Noto Sans JP', system-ui, sans-serif",
  },
  btnNyuka: {
    width: "100%", marginTop: 8, padding: "10px 12px", borderRadius: 999,
    border: `1.5px solid ${T.softBorder}`, background: "rgba(81,104,42,0.08)",
    color: T.green, fontSize: 13, fontWeight: 500, cursor: "pointer",
    fontFamily: "'Noto Sans JP', system-ui, sans-serif",
  },
  btnUrl: {
    display: "block", width: "100%", textAlign: "center", marginTop: 10,
    padding: "10px 12px", borderRadius: 999, border: `1.5px solid ${T.softBorder}`,
    background: "rgba(81,104,42,0.06)", color: T.green, fontSize: 13, fontWeight: 500,
    textDecoration: "none", boxSizing: "border-box",
  },
  cardGrid: { display: "grid", gridTemplateColumns: "1fr", gap: 16 },
  card: { background: T.card, border: "none", borderRadius: 28, overflow: "hidden", width: "100%", boxSizing: "border-box" },
  cardOpen: {},
  cardMain: {
    padding: "16px 16px", cursor: "pointer", display: "flex",
    flexDirection: "column", alignItems: "stretch", justifyContent: "flex-start", gap: 5,
  },
  cardName: { fontSize: 17, fontWeight: 500, color: T.green, lineHeight: 1.35, letterSpacing: "0.01em", wordBreak: "break-word" },
  cardQty: { fontSize: 15, fontWeight: 500, color: T.qty, letterSpacing: "0.02em" },
  cardSubText: { fontSize: 15, fontWeight: 500, color: T.textSub, lineHeight: 1.5 },
  cardArrow: open => ({
    width: 25, height: 25, borderRadius: "50%", background: T.green, color: "#fff",
    display: "grid", placeItems: "center", fontSize: 18, fontWeight: 400, flexShrink: 0,
    transform: open ? "rotate(180deg)" : "none", transition: "transform .2s ease", lineHeight: 1,
  }),
  cardDetail: { borderTop: "none", padding: "14px 18px 18px" },
  detailRow: {
    display: "flex", justifyContent: "space-between", alignItems: "center",
    gap: 14, padding: "8px 0", fontSize: 14, borderBottom: "1px solid rgba(81,104,42,0.10)",
  },
  dk: { color: T.textMuted, fontSize: 12, fontWeight: 500, whiteSpace: "nowrap" },
  dv: { fontWeight: 500, color: T.green, textAlign: "right", wordBreak: "break-word" },
  formBox: { background: T.card, border: "none", borderRadius: 28, padding: 20, marginTop: 0, boxSizing: "border-box" },
  formGrid: { display: "grid", gridTemplateColumns: "1fr", gap: 14 },
  formGroup: { display: "flex", flexDirection: "column", gap: 7 },
  label: { fontSize: 12, fontWeight: 500, color: T.textMuted, letterSpacing: "0.08em" },
  input: {
    background: "#fff", border: `1.5px solid ${T.softBorder}`, color: T.green,
    padding: "10px 14px", borderRadius: 16, fontSize: 16, lineHeight: "22px", height: 46,
    fontFamily: "'Noto Sans JP', system-ui, sans-serif", outline: "none",
    width: "100%", maxWidth: "100%", boxSizing: "border-box", appearance: "none", accentColor: T.green,
  },
  textarea: {
    background: "#fff", border: `1.5px solid ${T.softBorder}`, color: T.green,
    padding: "10px 14px", borderRadius: 16, fontSize: 16, lineHeight: "22px",
    fontFamily: "'Noto Sans JP', system-ui, sans-serif", outline: "none",
    width: "100%", maxWidth: "100%", minHeight: 90, resize: "vertical", boxSizing: "border-box",
  },
  select: {
    background: "#fff", border: `1.5px solid ${T.softBorder}`, color: T.green,
    padding: "10px 14px", borderRadius: 16, fontSize: 16, lineHeight: "22px", height: 46,
    fontFamily: "'Noto Sans JP', system-ui, sans-serif", outline: "none",
    width: "100%", maxWidth: "100%", boxSizing: "border-box",
  },
  editInline: { marginTop: 12, display: "flex", flexDirection: "column", gap: 9 },
  editInput: {
    padding: "10px 13px", fontSize: 16, lineHeight: "22px", minHeight: 44, borderRadius: 15,
    border: `1.5px solid ${T.softBorder}`, background: "#fff", color: T.green,
    fontFamily: "'Noto Sans JP', system-ui, sans-serif", width: "100%", maxWidth: "100%",
    boxSizing: "border-box", appearance: "none", accentColor: T.green,
  },
  editBtns: { display: "flex", gap: 8 },
  editSave: {
    flex: 1, padding: "10px 8px", borderRadius: 999, fontSize: 13, fontWeight: 500,
    cursor: "pointer", background: T.green, color: "#fff", border: "none",
    fontFamily: "'Noto Sans JP', system-ui, sans-serif",
  },
  editCancel: {
    flex: 1, padding: "10px 8px", borderRadius: 999, fontSize: 13, fontWeight: 500,
    cursor: "pointer", background: "rgba(255,255,255,0.65)", color: T.textMuted,
    border: `1.5px solid ${T.softBorder}`, fontFamily: "'Noto Sans JP', system-ui, sans-serif",
  },
  empty: {
    textAlign: "center", padding: "58px 20px", color: T.textMuted,
    display: "flex", flexDirection: "column", alignItems: "center", gap: 12, fontWeight: 500,
  },
  profitPos: { color: T.ageFresh, fontWeight: 500 },
  profitNeg: { color: T.ageOld, fontWeight: 500 },
  summaryBox: { background: T.card, border: "none", borderRadius: 28, padding: 18, marginBottom: 16 },
  summaryTabs: { display: "flex", gap: 5, marginBottom: 14 },
  summaryTab: active => ({
    flex: 1, padding: "10px 12px", borderRadius: 999, border: `1px solid ${T.green}`,
    background: active ? T.green : T.card, color: active ? "#fff" : T.green,
    fontSize: 14, fontWeight: 500, cursor: "pointer", fontFamily: "'Noto Sans JP', system-ui, sans-serif",
  }),
  summaryGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 },
  summaryItem: { background: T.bg, borderRadius: 22, padding: "12px 14px" },
  summaryLabel: { fontSize: 12, fontWeight: 500, color: T.textMuted, marginBottom: 5 },
  summaryValue: { fontSize: 20, fontWeight: 500, color: T.green },
};

// ---- 汎用カードコンポーネント ----
function StockCard({ mainContent, subContent, detailContent }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ ...S.card, ...(open ? S.cardOpen : {}) }}>
      <div style={S.cardMain} onClick={() => setOpen(o => !o)}>
        <div style={{ width: "100%" }}>{mainContent}</div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, width: "100%" }}>
          <div style={{ flex: 1, minWidth: 0 }}>{subContent}</div>
          <span style={S.cardArrow(open)}>↓</span>
        </div>
      </div>
      {open && <div style={S.cardDetail}>{detailContent}</div>}
    </div>
  );
}

// ---- 在庫カード ----
function ZaikoCard({ item, stores, onDelete, onUpdate, onSold }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [qty, setQty] = useState(item.qty);
  const [buy, setBuy] = useState(item.buy);
  const [sell, setSell] = useState(item.sell);
  const [buyDate, setBuyDate] = useState(item.buyDate);
  const [selling, setSelling] = useState(false);
  const [soldQty, setSoldQty] = useState("");
  const [soldPieces, setSoldPieces] = useState("");
  const [soldBuyUnit, setSoldBuyUnit] = useState("");
  const [soldSellUnit, setSoldSellUnit] = useState("");
  const [soldDate, setSoldDate] = useState(new Date().toISOString().slice(0, 10));
  const [soldStoreId, setSoldStoreId] = useState("");

  const openSellingForm = () => {
    // 数値部分だけセット（単位は固定表示するので分離）
    const parsed = parseQty(item.qty);
    setSoldQty(parsed ? String(parsed.num) : "");
    setSoldPieces("");
    setSoldBuyUnit(item.buy ? String(item.buy) : "");
    setSoldSellUnit(item.sell ? String(item.sell) : "");
    setSoldDate(new Date().toISOString().slice(0, 10));
    setSoldStoreId(stores.length > 0 ? String(stores[0].id) : "");
    setSelling(true);
  };

  const profit = (item.sell || 0) - (item.buy || 0);
  const ds = daysSince(item.buyDate);

  const handleSave = async () => {
    await onUpdate(item.id, { name, qty, buy: parseFloat(buy) || 0, sell: parseFloat(sell) || 0, buy_date: buyDate });
    setEditing(false);
  };

  const handleSoldSubmit = () => {
    if (!soldStoreId) return alert("販売先店舗を選択してください");
    const store = stores.find(s => String(s.id) === soldStoreId);
    // 数値＋単位を結合してqtyを構成
    const qtyUnit = getQtyUnit(item.qty) || "kg";
    const qtyWithUnit = soldQty ? `${soldQty}${qtyUnit}` : "";
    onSold(item, {
      qty: qtyWithUnit,
      pieces: soldPieces,
      buyUnit: parseFloat(soldBuyUnit) || 0,
      sellUnit: parseFloat(soldSellUnit) || 0,
      soldDate,
      storeId: store ? store.id : null,
      storeName: store ? store.name : "",
    });
    setSelling(false);
  };

  return (
    <StockCard
      mainContent={<div style={{ ...S.cardName, textAlign: "left", width: "100%" }}>{item.name}</div>}
      subContent={
        <div style={{ display: "flex", alignItems: "center", gap: 23, overflow: "hidden" }}>
          <span style={S.cardQty}>{item.qty || "—"}</span>
          {ds && <span style={{ fontSize: 15, color: ds.color, fontWeight: 500, whiteSpace: "nowrap" }}>{ds.label}</span>}
        </div>
      }
      detailContent={
        <>
          {[
            ["仕入れ単価", item.buy ? `¥${Number(item.buy).toLocaleString()}` : "—"],
            ["販売単価", item.sell ? `¥${Number(item.sell).toLocaleString()}` : "—"],
            ["粗利", item.buy || item.sell ? (
              <span style={profit > 0 ? S.profitPos : profit < 0 ? S.profitNeg : {}}>
                {profit >= 0 ? "+¥" : "¥"}{Number(profit).toLocaleString()}
              </span>
            ) : "—"],
          ].map(([k, v], i, a) => (
            <div key={k} style={{ ...S.detailRow, borderBottom: i === a.length - 1 ? "none" : undefined }}>
              <span style={S.dk}>{k}</span><span style={S.dv}>{v}</span>
            </div>
          ))}

          {editing ? (
            <div style={S.editInline}>
              <input style={S.editInput} value={name} onChange={e => setName(e.target.value)} placeholder="品目" />
              <input style={S.editInput} value={qty} onChange={e => setQty(e.target.value)} placeholder="数量" />
              <input style={S.editInput} value={buy} onChange={e => setBuy(e.target.value)} type="number" placeholder="仕入れ単価" />
              <input style={S.editInput} value={sell} onChange={e => setSell(e.target.value)} type="number" placeholder="販売単価" />
              <input style={S.editInput} value={buyDate} onChange={e => setBuyDate(e.target.value)} type="date" />
              <div style={S.editBtns}>
                <button style={S.editSave} onClick={handleSave}>保存</button>
                <button style={S.editCancel} onClick={() => setEditing(false)}>キャンセル</button>
              </div>
            </div>
          ) : (
            <button style={S.btnEdit} onClick={() => setEditing(true)}>編集</button>
          )}

          {selling ? (
            <div style={S.editInline}>
              {(() => {
                const qtyUnit = getQtyUnit(item.qty) || "kg";
                const uLabel = isPcUnit(qtyUnit) ? qtyUnit : "kg";
                const rowStyle = {
                  display: "flex", alignItems: "center",
                  background: "#f8f8f4", borderRadius: 10, padding: "12px 14px", gap: 12, marginBottom: 4,
                };
                const labelStyle = { fontSize: 12, fontWeight: 500, color: T.textMuted, whiteSpace: "nowrap", minWidth: 60 };
                const valInputStyle = {
                  flex: 1, border: "none", background: "transparent", textAlign: "center",
                  fontSize: 14, color: T.textMain, fontFamily: "'Noto Sans JP', system-ui, sans-serif",
                  outline: "none", minWidth: 0,
                };
                const unitStyle = { fontSize: 13, color: T.textMuted, whiteSpace: "nowrap" };
                return <>
                  {/* 卸先 */}
                  <div style={rowStyle}>
                    <span style={labelStyle}>卸先</span>
                    {stores.length === 0 ? (
                      <span style={{ flex: 1, fontSize: 13, color: T.ageOld }}>店舗マスタから登録してください</span>
                    ) : (
                      <select style={{ ...valInputStyle, textAlign: "center" }} value={soldStoreId} onChange={e => setSoldStoreId(e.target.value)}>
                        <option value="">選択</option>
                        {stores.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
                      </select>
                    )}
                  </div>
                  {/* 数量 */}
                  <div style={rowStyle}>
                    <span style={labelStyle}>数量</span>
                    <input style={valInputStyle} type="number" value={soldQty} onChange={e => setSoldQty(e.target.value)} placeholder="0" />
                    <span style={unitStyle}>{uLabel}</span>
                  </div>
                  {/* 入数 */}
                  <div style={rowStyle}>
                    <span style={labelStyle}>入数</span>
                    <input style={valInputStyle} value={soldPieces} onChange={e => setSoldPieces(e.target.value)} placeholder="例：20本" />
                  </div>
                  {/* 仕入単価 */}
                  <div style={rowStyle}>
                    <span style={labelStyle}>仕入単価</span>
                    <input style={valInputStyle} type="number" value={soldBuyUnit} onChange={e => setSoldBuyUnit(e.target.value)} placeholder="0" />
                    <span style={unitStyle}>円/{uLabel}</span>
                  </div>
                  {/* 販売単価 */}
                  <div style={rowStyle}>
                    <span style={labelStyle}>販売単価</span>
                    <input style={valInputStyle} type="number" value={soldSellUnit} onChange={e => setSoldSellUnit(e.target.value)} placeholder="0" />
                    <span style={unitStyle}>円/{uLabel}</span>
                  </div>
                  {/* 販売日 */}
                  <div style={rowStyle}>
                    <span style={labelStyle}>販売日</span>
                    <input style={valInputStyle} type="date" value={soldDate} onChange={e => setSoldDate(e.target.value)} />
                  </div>
                </>;
              })()}
              <div style={S.editBtns}>
                <button style={S.editSave} onClick={handleSoldSubmit}>販売済みにする</button>
                <button style={S.editCancel} onClick={() => setSelling(false)}>キャンセル</button>
              </div>
            </div>
          ) : (
            <button style={S.btnNyuka} onClick={openSellingForm}>販売済み</button>
          )}

          <button style={S.btnDel} onClick={() => onDelete(item.id)}>削除</button>
        </>
      }
    />
  );
}

// ---- 品目オートコンプリート入力 ----
function NyukaNameInput({ value, products, onChange }) {
  const [focused, setFocused] = useState(false);
  const candidates = focused && value
    ? products.filter(p => matchProduct(p.name, value)).slice(0, 8)
    : [];

  return (
    <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
      <input
        style={{
          width: "100%", border: "none", background: "transparent", textAlign: "center",
          fontSize: 14, color: T.textMain, fontFamily: "'Noto Sans JP', system-ui, sans-serif",
          outline: "none", padding: 0, boxSizing: "border-box",
        }}
        value={value}
        onChange={e => onChange(e.target.value, undefined)}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        placeholder="例：インゲン…"
        autoComplete="off"
      />
      {candidates.length > 0 && (
        <div style={{
          position: "absolute", top: "100%", left: 0, right: 0, zIndex: 100,
          background: "#fff", borderRadius: 16, boxShadow: "0 4px 20px rgba(81,104,42,0.18)",
          border: `1.5px solid ${T.softBorder}`, overflow: "hidden", marginTop: 4,
        }}>
          {candidates.map(p => (
            <div
              key={p.id}
              onMouseDown={() => onChange(p.name, p.sellPrice)}
              style={{
                padding: "12px 16px", cursor: "pointer", fontSize: 15, color: T.green,
                fontWeight: 500, display: "flex", justifyContent: "space-between",
                alignItems: "center", borderBottom: `1px solid rgba(81,104,42,0.08)`,
              }}
              onMouseEnter={e => e.currentTarget.style.background = "rgba(81,104,42,0.06)"}
              onMouseLeave={e => e.currentTarget.style.background = ""}
            >
              <span>{p.name}</span>
              {p.sellPrice > 0 && (
                <span style={{ fontSize: 12, color: T.textMuted, fontWeight: 400 }}>
                  ¥{p.sellPrice.toLocaleString()}/kg
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- 入荷予定カード ----
function NyukaCard({ item, products, onDelete, onUpdate, onNyukazumi }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [qty, setQty] = useState(item.qty);
  const [date, setDate] = useState(item.date);
  const [place, setPlace] = useState(item.place);
  const [buy, setBuy] = useState(item.buy);
  const initSell = () => {
    const prod = products ? products.find(p => p.name === item.name) : null;
    return prod ? String(prod.sellPrice || "") : "";
  };
  const [sell, setSell] = useState(initSell);
  const dl = daysLeft(item.date);

  const handleSave = async () => {
    await onUpdate(item.id, { name, qty, date, place, buy: parseFloat(buy) || 0 });
    // 販売価格をproductsテーブルに保存
    if (sell !== "") {
      const prod = products ? products.find(p => p.name === name) : null;
      if (prod) {
        await sbFetch("products", { method: "PATCH", params: `?id=eq.${prod.id}`, body: { sell_price: parseFloat(sell) || 0 } });
      } else {
        await sbFetch("products", { method: "POST", body: { id: Date.now(), name: name.trim(), sell_price: parseFloat(sell) || 0, sell_unit: "kg" } });
      }
    }
    setEditing(false);
  };

  return (
    <StockCard
      mainContent={<div style={{ ...S.cardName, textAlign: "left", width: "100%" }}>{item.name}</div>}
      subContent={
        <div style={{ display: "flex", alignItems: "center", gap: 18, overflow: "hidden" }}>
          <span style={S.cardQty}>{item.qty || "—"}</span>
          {dl && <span style={{ fontSize: 15, color: dl.color, fontWeight: 500, whiteSpace: "nowrap" }}>{dl.label}</span>}
        </div>
      }
      detailContent={
        <>
          {(() => {
            const prod = products ? products.find(p => p.name === item.name) : null;
            return [
              ["入荷日", formatDate(item.date)],
              ["受取場所", item.place === "市場" ? "尼崎市場" : item.place === "ヤマト" ? "ヤマト" : item.place === "佐川" ? "佐川" : item.place || "—"],
              ["仕入れ単価", item.buy ? `¥${Number(item.buy).toLocaleString()}` : "—"],
              ["販売価格", prod && prod.sellPrice ? priceLabel(prod.sellPrice, getQtyUnit(item.qty)) : "—"],
            ];
          })().map(([k, v], i, a) => (
            <div key={k} style={{ ...S.detailRow, borderBottom: i === a.length - 1 ? "none" : undefined }}>
              <span style={S.dk}>{k}</span><span style={S.dv}>{v}</span>
            </div>
          ))}

          {editing ? (
            <div style={S.editInline}>
              <input style={S.editInput} value={name} onChange={e => setName(e.target.value)} placeholder="品目" />
              <input style={S.editInput} value={qty} onChange={e => setQty(e.target.value)} placeholder="数量" />
              <input style={S.editInput} value={date} onChange={e => setDate(e.target.value)} type="date" />
              <select style={S.editInput} value={place} onChange={e => setPlace(e.target.value)}>
                <option value="市場">尼崎市場</option>
                <option value="ヤマト">ヤマト営業所</option>
                <option value="佐川">佐川営業所</option>
              </select>
              <input style={S.editInput} value={buy} onChange={e => setBuy(e.target.value)} type="number" placeholder="仕入れ単価" />
              <input style={S.editInput} value={sell} onChange={e => setSell(e.target.value)} type="number" placeholder="販売価格 (円/kg)" />
              <div style={S.editBtns}>
                <button style={S.editSave} onClick={handleSave}>保存</button>
                <button style={S.editCancel} onClick={() => setEditing(false)}>キャンセル</button>
              </div>
            </div>
          ) : (
            <button style={S.btnEdit} onClick={() => setEditing(true)}>編集</button>
          )}
          <button style={S.btnNyuka} onClick={() => onNyukazumi(item)}>入荷済み</button>
          <button style={S.btnDel} onClick={() => onDelete(item.id)}>削除</button>
        </>
      }
    />
  );
}

// ---- 販売済みカード ----
function SoldCard({ item, onDelete, onRestore }) {
  return (
    <StockCard
      mainContent={<div style={{ ...S.cardName, textAlign: "left", width: "100%" }}>{item.name}</div>}
      subContent={
        <div style={{ display: "flex", alignItems: "center", gap: 18, overflow: "hidden" }}>
          <span style={S.cardQty}>{item.qty || "—"}</span>
          {item.storeName && (
            <span style={{ fontSize: 13, color: T.textMuted, fontWeight: 500, whiteSpace: "nowrap",
              background: "rgba(81,104,42,0.08)", borderRadius: 999, padding: "2px 10px" }}>
              {item.storeName}
            </span>
          )}
          <span style={{ fontSize: 15, color: T.textSub, fontWeight: 500, whiteSpace: "nowrap" }}>
            {formatDate(item.soldDate)}
          </span>
        </div>
      }
      detailContent={
        <>
          {(() => {
            const unit = getQtyUnit(item.qty);
            const uLabel = isPcUnit(unit) ? unit || "pc" : "kg";
            return [
              ["商品名", item.name || "—"],
              ["販売先", item.storeName || "—"],
              ["数量", item.qty || "—"],
              ...(item.pieces ? [["入数", item.pieces]] : []),
              [`仕入単価(/${uLabel})`, item.buyUnit ? `¥${Number(item.buyUnit).toLocaleString()}` : "—"],
              [`販売単価(/${uLabel})`, item.sellUnit ? `¥${Number(item.sellUnit).toLocaleString()}` : "—"],
              ["仕入原価", item.buy ? `¥${Number(item.buy).toLocaleString()}` : "—"],
              ["売上", item.sell ? `¥${Number(item.sell).toLocaleString()}` : "—"],
              ["粗利", <span style={item.profit > 0 ? S.profitPos : item.profit < 0 ? S.profitNeg : {}}>
                {item.profit >= 0 ? "+¥" : "¥"}{Number(item.profit).toLocaleString()}
              </span>],
              ["販売日", formatDate(item.soldDate)],
            ];
          })().map(([k, v], i, a) => (
            <div key={k} style={{ ...S.detailRow, borderBottom: i === a.length - 1 ? "none" : undefined }}>
              <span style={S.dk}>{k}</span><span style={S.dv}>{v}</span>
            </div>
          ))}
          <button style={S.btnNyuka} onClick={() => onRestore(item)}>在庫に戻す</button>
          <button style={S.btnDel} onClick={() => onDelete(item.id)}>削除</button>
        </>
      }
    />
  );
}

// ---- 店舗マスタ管理画面 ----
function StoreManager({ stores, onAdd, onDelete }) {
  const [newName, setNewName] = useState("");
  const [showForm, setShowForm] = useState(false);

  const handleAdd = async () => {
    if (!newName.trim()) return alert("店舗名を入力してください");
    await onAdd(newName.trim());
    setNewName("");
    setShowForm(false);
  };

  return (
    <div>
      <div style={S.sectionHead}>
        <div style={S.sectionTitle}>店舗マスタ</div>
        <button style={S.btnAddCircle} onClick={() => setShowForm(v => !v)}>＋</button>
      </div>

      {showForm && (
        <div style={{ ...S.formBox, marginBottom: 16 }}>
          <div style={S.formGrid}>
            <div style={S.formGroup}>
              <label style={S.label}>店舗名</label>
              <input style={S.input} value={newName} onChange={e => setNewName(e.target.value)} placeholder="例：なんば飲食店" />
            </div>
            <button style={S.btnPrimary} onClick={handleAdd}>追加する</button>
          </div>
        </div>
      )}

      {stores.length === 0 ? (
        <div style={S.empty}><p>店舗が登録されていません</p></div>
      ) : (
        <div style={S.cardGrid}>
          {stores.map(s => (
            <div key={s.id} style={{ ...S.card, padding: "14px 18px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 16, fontWeight: 500, color: T.green }}>{s.name}</span>
              <button
                style={{ ...S.btnDel, width: "auto", marginTop: 0, padding: "6px 16px", fontSize: 12 }}
                onClick={() => onDelete(s.id)}
              >
                削除
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- 売上分析画面 ----
function BunsekiView({ sold, stores }) {
  const today = new Date().toISOString().slice(0, 10);
  const firstOfMonth = today.slice(0, 7) + "-01";
  const [fromDate, setFromDate] = useState(firstOfMonth);
  const [toDate, setToDate] = useState(today);
  const [filterStore, setFilterStore] = useState("all");

  const filtered = sold.filter(item => {
    if (!isInRange(item.soldDate, fromDate, toDate)) return false;
    if (filterStore !== "all" && String(item.storeId) !== filterStore) return false;
    return true;
  });

  const totalSales = filtered.reduce((a, i) => a + Number(i.sell || 0), 0);
  const totalCost = filtered.reduce((a, i) => a + Number(i.buy || 0), 0);
  const totalProfit = filtered.reduce((a, i) => a + Number(i.profit || 0), 0);
  const profitRate = totalSales > 0 ? (totalProfit / totalSales * 100).toFixed(1) : "—";

  // 店舗別集計
  const byStore = {};
  filtered.forEach(item => {
    const key = item.storeName || "未設定";
    if (!byStore[key]) byStore[key] = { sales: 0, cost: 0, profit: 0, count: 0 };
    byStore[key].sales += Number(item.sell || 0);
    byStore[key].cost += Number(item.buy || 0);
    byStore[key].profit += Number(item.profit || 0);
    byStore[key].count += 1;
  });

  // 商品別集計
  const byProduct = {};
  filtered.forEach(item => {
    const key = item.name;
    if (!byProduct[key]) byProduct[key] = { sales: 0, cost: 0, profit: 0, qty: 0 };
    byProduct[key].sales += Number(item.sell || 0);
    byProduct[key].cost += Number(item.buy || 0);
    byProduct[key].profit += Number(item.profit || 0);
  });

  const tableStyle = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
  const thStyle = { textAlign: "left", padding: "8px 10px", color: T.textMuted, fontWeight: 500, fontSize: 11,
    borderBottom: `1px solid rgba(81,104,42,0.15)` };
  const tdStyle = { padding: "10px 10px", borderBottom: `1px solid rgba(81,104,42,0.08)`, color: T.green, fontWeight: 500 };
  const tdNumStyle = { ...tdStyle, textAlign: "right" };

  return (
    <div>
      <div style={S.sectionHead}>
        <div style={S.sectionTitle}>売上分析</div>
        <div />
      </div>

      {/* フィルター */}
      <div style={{ ...S.formBox, marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <input type="date" style={{ ...S.input, flex: 1 }} value={fromDate} onChange={e => setFromDate(e.target.value)} />
          <span style={{ color: T.textMuted, fontWeight: 500, flexShrink: 0 }}>〜</span>
          <input type="date" style={{ ...S.input, flex: 1 }} value={toDate} onChange={e => setToDate(e.target.value)} />
        </div>
        <select style={S.select} value={filterStore} onChange={e => setFilterStore(e.target.value)}>
          <option value="all">全店舗</option>
          {stores.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
        </select>
      </div>

      {/* サマリー */}
      <div style={{ ...S.summaryBox, marginBottom: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div style={S.summaryItem}>
            <div style={S.summaryLabel}>売上合計</div>
            <div style={S.summaryValue}>¥{totalSales.toLocaleString()}</div>
          </div>
          <div style={S.summaryItem}>
            <div style={S.summaryLabel}>粗利益</div>
            <div style={{ ...S.summaryValue, ...(totalProfit >= 0 ? S.profitPos : S.profitNeg) }}>
              ¥{totalProfit.toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      {/* 店舗別 */}
      {Object.keys(byStore).length > 0 && (
        <div style={{ ...S.formBox, marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: T.green, marginBottom: 10 }}>店舗別</div>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>店舗</th>
                <th style={{ ...thStyle, textAlign: "right" }}>売上</th>
                <th style={{ ...thStyle, textAlign: "right" }}>粗利</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(byStore).sort((a, b) => b[1].sales - a[1].sales).map(([name, d]) => (
                <tr key={name}>
                  <td style={tdStyle}>{name}</td>
                  <td style={tdNumStyle}>¥{d.sales.toLocaleString()}</td>
                  <td style={{ ...tdNumStyle, ...(d.profit >= 0 ? S.profitPos : S.profitNeg) }}>
                    {d.profit >= 0 ? "+" : ""}¥{d.profit.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 商品別 */}
      {Object.keys(byProduct).length > 0 && (
        <div style={{ ...S.formBox, marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: T.green, marginBottom: 10 }}>商品別</div>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>商品</th>
                <th style={{ ...thStyle, textAlign: "right" }}>売上</th>
                <th style={{ ...thStyle, textAlign: "right" }}>粗利</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(byProduct).sort((a, b) => b[1].sales - a[1].sales).map(([name, d]) => (
                <tr key={name}>
                  <td style={tdStyle}>{name}</td>
                  <td style={tdNumStyle}>¥{d.sales.toLocaleString()}</td>
                  <td style={{ ...tdNumStyle, ...(d.profit >= 0 ? S.profitPos : S.profitNeg) }}>
                    {d.profit >= 0 ? "+" : ""}¥{d.profit.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 販売明細 */}
      {filtered.length > 0 && (
        <div style={{ ...S.formBox, marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: T.green, marginBottom: 10 }}>販売明細</div>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>商品</th>
                <th style={thStyle}>数量</th>
                <th style={thStyle}>入数</th>
                <th style={{ ...thStyle, textAlign: "right" }}>売上</th>
                <th style={{ ...thStyle, textAlign: "right" }}>粗利</th>
              </tr>
            </thead>
            <tbody>
              {[...filtered].sort((a, b) => (b.soldDate || "").localeCompare(a.soldDate || "")).map(item => (
                <tr key={item.id}>
                  <td style={tdStyle}>{item.name}</td>
                  <td style={tdStyle}>{item.qty || "—"}</td>
                  <td style={tdStyle}>{item.pieces || "—"}</td>
                  <td style={tdNumStyle}>¥{Number(item.sell || 0).toLocaleString()}</td>
                  <td style={{ ...tdNumStyle, ...(item.profit >= 0 ? S.profitPos : S.profitNeg) }}>
                    {item.profit >= 0 ? "+" : ""}¥{Number(item.profit || 0).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length === 0 && (
        <div style={S.empty}><p>該当する販売データがありません</p></div>
      )}
    </div>
  );
}

// ---- メインアプリ ----
export default function App() {
  const [tab, setTab] = useState("zaiko");
  const [zaiko, setZaiko] = useState([]);
  const [nyuka, setNyuka] = useState([]);
  const [sold, setSold] = useState([]);
  const [stores, setStores] = useState([]);
  const [products, setProducts] = useState([]);
  const [soldSummaryMode, setSoldSummaryMode] = useState("month");

  const [syncMsg, setSyncMsg] = useState("読み込み中...");
  const [syncColor, setSyncColor] = useState(T.textMuted);

  const [showZaikoForm, setShowZaikoForm] = useState(false);
  const [showNyukaForm, setShowNyukaForm] = useState(false);

  const [zName, setZName] = useState("");
  const [zQty, setZQty] = useState("");
  const [zBuy, setZBuy] = useState("");
  const [zSell, setZSell] = useState("");
  const [zDate, setZDate] = useState("");

  const [nName, setNName] = useState("");
  const [nQty, setNQty] = useState("");
  const [nDate, setNDate] = useState("");
  const [nPlace, setNPlace] = useState("");
  const [nBuy, setNBuy] = useState("");
  const [nSell, setNSell] = useState("");
  const [zaikoDesc, setZaikoDesc] = useState(false); // false=古い順(デフォルト) true=新着順

  const showSync = useCallback((msg, color, auto = true) => {
    setSyncMsg(msg);
    setSyncColor(color);
    if (auto) setTimeout(() => setSyncMsg(""), 2500);
  }, []);

  const loadAll = useCallback(async () => {
    showSync("読み込み中...", T.textMuted, false);
    try {
      const [z, n, s, st, pr] = await Promise.all([
        sbFetch("zaiko", { params: "?order=id.asc" }),
        sbFetch("nyuka", { params: "?order=date.asc" }),
        sbFetch("sold", { params: "?order=sold_date.desc" }),
        sbFetch("stores", { params: "?order=id.asc" }),
        sbFetch("products", { params: "?order=name.asc" }),
      ]);
      setZaiko(z.map(toZaiko));
      setNyuka(n.map(toNyuka));
      setSold(s.map(toSold));
      setStores(st.map(toStore));
      setProducts(pr.map(toProduct));
      showSync("✓ 同期済み", T.ageFresh);
    } catch (e) {
      showSync("⚠ 読み込み失敗: " + e.message, T.ageOld, false);
    }
  }, [showSync]);

  useEffect(() => { loadAll(); }, [loadAll]);

  // ---- 在庫CRUD ----
  const addZaiko = async () => {
    if (!zName.trim()) return alert("品目を入力してください");
    showSync("保存中...", T.textMuted, false);
    try {
      await sbFetch("zaiko", {
        method: "POST",
        body: { id: Date.now(), name: zName, qty: zQty, buy: parseFloat(zBuy) || 0, sell: parseFloat(zSell) || 0, buy_date: zDate || new Date().toISOString().slice(0, 10) },
      });
      setZName(""); setZQty(""); setZBuy(""); setZSell(""); setZDate("");
      setShowZaikoForm(false);
      await loadAll();
    } catch (e) { showSync("⚠ 保存失敗: " + e.message, T.ageOld, false); }
  };

  const deleteZaiko = async id => {
    if (!confirm("削除しますか？")) return;
    showSync("削除中...", T.textMuted, false);
    try { await sbFetch("zaiko", { method: "DELETE", params: `?id=eq.${id}` }); await loadAll(); }
    catch (e) { showSync("⚠ 削除失敗", T.ageOld, false); }
  };

  const updateZaiko = async (id, data) => {
    showSync("保存中...", T.textMuted, false);
    try { await sbFetch("zaiko", { method: "PATCH", params: `?id=eq.${id}`, body: data }); await loadAll(); }
    catch (e) { showSync("⚠ 保存失敗: " + e.message, T.ageOld, false); }
  };

  // ---- 販売処理（0.01kg精度・単価・店舗対応） ----
  const handleSold = async (item, { qty, pieces, buyUnit, sellUnit, soldDate, storeId, storeName }) => {
    if (!qty.trim()) return alert("販売数量を入力してください");
    if (!confirm(`「${item.name}」を販売済みにしますか？`)) return;
    showSync("販売処理中...", T.textMuted, false);
    try {
      // 整数演算で0.01kg精度を保証
      const qtyNum = getQtyNumber(qty);
      const buyUnitNum = Number(buyUnit || 0);
      const sellUnitNum = Number(sellUnit || 0);

      // 金額計算（端数は四捨五入）
      const sales = Math.round(sellUnitNum * qtyNum * 100) / 100;
      const cost = Math.round(buyUnitNum * qtyNum * 100) / 100;
      const profit = Math.round((sales - cost) * 100) / 100;

      const remainingQty = subtractQty(item.qty, qty);

      await sbFetch("sold", {
        method: "POST",
        body: {
          id: Date.now(),
          source_id: item.id,
          name: item.name,
          qty,
          pieces: pieces || null,
          buy: cost,
          sell: sales,
          profit,
          buy_unit: buyUnitNum,
          sell_unit: sellUnitNum,
          store_id: storeId,
          store_name: storeName,
          sold_date: soldDate || new Date().toISOString().slice(0, 10),
        },
      });

      if (!remainingQty) {
        await sbFetch("zaiko", { method: "DELETE", params: `?id=eq.${item.id}` });
      } else {
        await sbFetch("zaiko", { method: "PATCH", params: `?id=eq.${item.id}`, body: { qty: remainingQty } });
      }

      setTab("sold");
      await loadAll();
    } catch (e) { showSync("⚠ 販売処理失敗: " + e.message, T.ageOld, false); }
  };

  // ---- 入荷予定CRUD ----
  const addNyuka = async () => {
    if (!nName.trim()) return alert("品目を入力してください");
    if (!nPlace) return alert("受取場所を選択してください");
    showSync("保存中...", T.textMuted, false);
    try {
      // 品目マスタに未登録なら自動追加（蓄積）
      const exists = products.find(p => p.name === nName.trim());
      if (!exists) {
        await sbFetch("products", {
          method: "POST",
          body: { id: Date.now(), name: nName.trim(), sell_price: parseFloat(nSell) || 0, sell_unit: "kg" },
        });
      } else if (nSell && parseFloat(nSell) !== exists.sellPrice) {
        // 販売価格が変わっていたら更新
        await sbFetch("products", {
          method: "PATCH",
          params: `?id=eq.${exists.id}`,
          body: { sell_price: parseFloat(nSell) },
        });
      }
      await sbFetch("nyuka", {
        method: "POST",
        body: { id: Date.now() + 1, name: nName.trim(), qty: nQty, date: nDate, place: nPlace, buy: parseFloat(nBuy) || 0 },
      });
      setNName(""); setNQty(""); setNDate(""); setNPlace(""); setNBuy(""); setNSell("");
      setShowNyukaForm(false);
      await loadAll();
    } catch (e) { showSync("⚠ 保存失敗: " + e.message, T.ageOld, false); }
  };

  const deleteNyuka = async id => {
    if (!confirm("削除しますか？")) return;
    showSync("削除中...", T.textMuted, false);
    try { await sbFetch("nyuka", { method: "DELETE", params: `?id=eq.${id}` }); await loadAll(); }
    catch (e) { showSync("⚠ 削除失敗", T.ageOld, false); }
  };

  const updateNyuka = async (id, data) => {
    showSync("保存中...", T.textMuted, false);
    try { await sbFetch("nyuka", { method: "PATCH", params: `?id=eq.${id}`, body: data }); await loadAll(); }
    catch (e) { showSync("⚠ 保存失敗: " + e.message, T.ageOld, false); }
  };

  const handleNyukazumi = async item => {
    if (!confirm("入荷済みにしますか？")) return;
    showSync("処理中...", T.textMuted, false);
    try {
      await sbFetch("zaiko", {
        method: "POST",
        body: { id: Date.now(), name: item.name, qty: item.qty, buy: item.buy, sell: 0, buy_date: item.date || new Date().toISOString().slice(0, 10) },
      });
      await sbFetch("nyuka", { method: "DELETE", params: `?id=eq.${item.id}` });
      await loadAll();
    } catch (e) { showSync("⚠ 処理失敗: " + e.message, T.ageOld, false); }
  };

  // ---- 販売済みCRUD ----
  const deleteSold = async id => {
    if (!confirm("販売済みデータを削除しますか？")) return;
    showSync("削除中...", T.textMuted, false);
    try { await sbFetch("sold", { method: "DELETE", params: `?id=eq.${id}` }); await loadAll(); }
    catch (e) { showSync("⚠ 削除失敗: " + e.message, T.ageOld, false); }
  };

  const restoreSold = async item => {
    if (!confirm(`「${item.name}」を在庫に戻しますか？`)) return;
    showSync("在庫に戻しています...", T.textMuted, false);
    try {
      const qtyNum = getQtyNumber(item.qty);
      const buyUnitPrice = item.buyUnit || (qtyNum ? Number(item.buy || 0) / qtyNum : 0);
      const sellUnitPrice = item.sellUnit || (qtyNum ? Number(item.sell || 0) / qtyNum : 0);

      const existing = zaiko.find(z => {
        const sameSource = item.sourceId && z.id === item.sourceId;
        const sameName = z.name === item.name;
        const sameBuy = Number(z.buy || 0) === Number(buyUnitPrice || 0);
        return sameSource || (sameName && sameBuy);
      });

      if (existing) {
        const newQty = addQty(existing.qty, item.qty);
        await sbFetch("zaiko", { method: "PATCH", params: `?id=eq.${existing.id}`, body: { qty: newQty, buy: buyUnitPrice, sell: sellUnitPrice } });
      } else {
        await sbFetch("zaiko", {
          method: "POST",
          body: { id: Date.now(), name: item.name, qty: item.qty, buy: buyUnitPrice, sell: sellUnitPrice, buy_date: new Date().toISOString().slice(0, 10) },
        });
      }
      await sbFetch("sold", { method: "DELETE", params: `?id=eq.${item.id}` });
      setTab("zaiko");
      await loadAll();
    } catch (e) { showSync("⚠ 在庫戻し失敗: " + e.message, T.ageOld, false); }
  };

  // ---- 店舗CRUD ----
  const addStore = async (name) => {
    showSync("保存中...", T.textMuted, false);
    try {
      await sbFetch("stores", { method: "POST", body: { id: Date.now(), name } });
      await loadAll();
    } catch (e) { showSync("⚠ 保存失敗: " + e.message, T.ageOld, false); }
  };

  const deleteStore = async id => {
    if (!confirm("この店舗を削除しますか？")) return;
    showSync("削除中...", T.textMuted, false);
    try { await sbFetch("stores", { method: "DELETE", params: `?id=eq.${id}` }); await loadAll(); }
    catch (e) { showSync("⚠ 削除失敗: " + e.message, T.ageOld, false); }
  };

  // タブ定義（新規開拓削除、売上分析・店舗マスタ追加）
  const TABS = [
    ["zaiko", "在庫"],
    ["nyuka", "入荷予定"],
    ["sold", "販売済み"],
    ["bunseki", "売上分析"],
    ["stores", "店舗"],
  ];

  return (
    <>
      <style>{`
        html, body, #root { margin: 0; min-height: 100%; background: ${T.bg}; }
        * { box-sizing: border-box; }
        .tab-scroll::-webkit-scrollbar { display: none; }
        button, input, textarea, select { -webkit-tap-highlight-color: transparent; accent-color: ${T.green}; }
        input[type="date"] { color: ${T.green}; accent-color: ${T.green}; }
        input[type="date"]::-webkit-calendar-picker-indicator { cursor: pointer; opacity: 0.75; }
      `}</style>

      <div style={S.body}>
        <div style={S.appShell}>
          <header style={S.header}>
            <img src="/umami-logo.svg" alt="UMAMI stock" style={S.logoImg} />
            <span style={{ ...S.syncText, color: syncColor }}>{syncMsg}</span>
          </header>

          <div className="tab-scroll" style={{ ...S.tabs, flexWrap: "nowrap", gap: 6, overflowX: "auto", scrollbarWidth: "none", msOverflowStyle: "none", WebkitOverflowScrolling: "touch" }}>
            {TABS.map(([key, label]) => (
              <button key={key} style={{ ...S.tab(tab === key), flex: "0 0 auto", whiteSpace: "nowrap", minWidth: 72 }} onClick={() => setTab(key)}>
                {label}
              </button>
            ))}
          </div>

          <div style={S.content}>
            {/* 在庫タブ */}
            {tab === "zaiko" && (
              <div>
                <div style={S.sectionHead}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={S.sectionTitle}>在庫</div>
                    <button
                      onClick={() => setZaikoDesc(v => !v)}
                      style={{ background: "none", border: "none", cursor: "pointer", padding: 0, fontSize: 18, lineHeight: 1 }}
                      title={zaikoDesc ? "古い順に戻す" : "新着順に並び替え"}
                    >
                      <span style={{ color: zaikoDesc ? T.green : T.textMuted }}>↑</span>
                      <span style={{ color: zaikoDesc ? T.textMuted : T.green }}>↓</span>
                    </button>
                  </div>
                  <button style={S.btnAddCircle} onClick={() => setShowZaikoForm(v => !v)}>＋</button>
                </div>
                {showZaikoForm ? (
                  <div style={S.formBox}>
                    <div style={S.formGrid}>
                      <div style={S.formGroup}>
                        <label style={S.label}>品目</label>
                        <input style={S.input} value={zName} onChange={e => setZName(e.target.value)} placeholder="例：ホワイトアスパラ(北海道)…" />
                      </div>
                      <div style={S.formGroup}>
                        <label style={S.label}>数量</label>
                        <input style={S.input} value={zQty} onChange={e => setZQty(e.target.value)} placeholder="例：10kg、5pc" />
                      </div>
                      <div style={S.formGroup}>
                        <label style={S.label}>仕入れ日</label>
                        <input type="date" style={S.input} value={zDate} onChange={e => setZDate(e.target.value)} />
                      </div>
                      <div style={S.formGroup}>
                        <label style={S.label}>仕入れ単価（円・税抜）</label>
                        <input type="number" style={S.input} value={zBuy} onChange={e => setZBuy(e.target.value)} placeholder="0" />
                      </div>
                      <div style={S.formGroup}>
                        <label style={S.label}>販売単価（円・税抜）</label>
                        <input type="number" style={S.input} value={zSell} onChange={e => setZSell(e.target.value)} placeholder="0" />
                      </div>
                      <button style={S.btnPrimary} onClick={addZaiko}>追加する</button>
                    </div>
                  </div>
                ) : zaiko.length === 0 ? (
                  <div style={S.empty}><p>在庫データなし</p></div>
                ) : (
                  <div style={S.cardGrid}>
                    {(zaikoDesc ? [...zaiko].reverse() : zaiko).map(item => (
                      <ZaikoCard key={item.id} item={item} stores={stores} onDelete={deleteZaiko} onUpdate={updateZaiko} onSold={handleSold} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 入荷予定タブ */}
            {tab === "nyuka" && (
              <div>
                <div style={S.sectionHead}>
                  <div style={S.sectionTitle}>入荷予定</div>
                  <button style={S.btnAddCircle} onClick={() => setShowNyukaForm(v => !v)}>
                    <span style={S.plusIcon}>＋</span>
                  </button>
                </div>
                {showNyukaForm ? (
                  <div style={S.formBox}>
                    {(() => {
                      const nRowStyle = {
                        display: "flex", alignItems: "center",
                        background: "#f8f8f4", borderRadius: 10, padding: "12px 14px", gap: 12, marginBottom: 4,
                      };
                      const nLabelStyle = { fontSize: 12, fontWeight: 500, color: T.textMuted, whiteSpace: "nowrap", minWidth: 60 };
                      const nValStyle = {
                        flex: 1, border: "none", background: "transparent", textAlign: "center",
                        fontSize: 14, color: T.textMain, fontFamily: "'Noto Sans JP', system-ui, sans-serif",
                        outline: "none", minWidth: 0,
                      };
                      const nUnitStyle = { fontSize: 13, color: T.textMuted, whiteSpace: "nowrap" };
                      return (
                        <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
                          {/* 品目（オートコンプリート） */}
                          <div style={nRowStyle}>
                            <span style={nLabelStyle}>品目</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <NyukaNameInput
                                value={nName}
                                products={products}
                                onChange={(name, sellPrice) => {
                                  setNName(name);
                                  if (sellPrice !== undefined) setNSell(String(sellPrice));
                                }}
                              />
                            </div>
                          </div>
                          {/* 数量 */}
                          <div style={nRowStyle}>
                            <span style={nLabelStyle}>数量</span>
                            <input style={nValStyle} value={nQty} onChange={e => setNQty(e.target.value)} placeholder="例：50" />
                          </div>
                          {/* 入荷日 */}
                          <div style={nRowStyle}>
                            <span style={nLabelStyle}>入荷日</span>
                            <input style={nValStyle} type="date" value={nDate} onChange={e => setNDate(e.target.value)} />
                          </div>
                          {/* 受取場所 */}
                          <div style={nRowStyle}>
                            <span style={nLabelStyle}>受取場所</span>
                            <select style={{ ...nValStyle, textAlign: "center" }} value={nPlace} onChange={e => setNPlace(e.target.value)}>
                              <option value="">選択</option>
                              <option value="市場">市場</option>
                              <option value="ヤマト">ヤマト</option>
                              <option value="佐川">佐川</option>
                            </select>
                          </div>
                          {/* 仕入れ単価 */}
                          <div style={nRowStyle}>
                            <span style={nLabelStyle}>仕入単価</span>
                            <input style={nValStyle} type="number" value={nBuy} onChange={e => setNBuy(e.target.value)} placeholder="0" />
                            <span style={nUnitStyle}>円/kg</span>
                          </div>
                          {/* 販売単価 */}
                          <div style={nRowStyle}>
                            <span style={nLabelStyle}>販売単価</span>
                            <input style={nValStyle} type="number" value={nSell} onChange={e => setNSell(e.target.value)} placeholder="0" />
                            <span style={nUnitStyle}>円/kg</span>
                          </div>
                          <button style={{ ...S.btnPrimary, marginTop: 8 }} onClick={addNyuka}>追加する</button>
                        </div>
                      );
                    })()}
                  </div>
                ) : nyuka.length === 0 ? (
                  <div style={S.empty}><p>入荷予定データなし</p></div>
                ) : (
                  <div style={S.cardGrid}>
                    {nyuka.map(item => (
                      <NyukaCard key={item.id} item={item} products={products} onDelete={deleteNyuka} onUpdate={updateNyuka} onNyukazumi={handleNyukazumi} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 販売済みタブ */}
            {tab === "sold" && (() => {
              const summary = calcSoldSummary(sold, soldSummaryMode);
              return (
                <div>
                  <div style={S.sectionHead}>
                    <div style={S.sectionTitle}>販売済み</div>
                    <button style={{ ...S.btnAddCircle, visibility: "hidden", pointerEvents: "none" }}>+</button>
                  </div>
                  <div style={S.summaryBox}>
                    <div style={S.summaryTabs}>
                      <button style={S.summaryTab(soldSummaryMode === "month")} onClick={() => setSoldSummaryMode("month")}>今月</button>
                      <button style={S.summaryTab(soldSummaryMode === "week")} onClick={() => setSoldSummaryMode("week")}>今週</button>
                    </div>
                    <div style={S.summaryGrid}>
                      <div style={S.summaryItem}>
                        <div style={S.summaryLabel}>{soldSummaryMode === "month" ? "今月売上" : "今週売上"}</div>
                        <div style={S.summaryValue}>¥{summary.sales.toLocaleString()}</div>
                      </div>
                      <div style={S.summaryItem}>
                        <div style={S.summaryLabel}>{soldSummaryMode === "month" ? "今月粗利" : "今週粗利"}</div>
                        <div style={{ ...S.summaryValue, ...(summary.profit >= 0 ? S.profitPos : S.profitNeg) }}>
                          ¥{summary.profit.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  </div>
                  {sold.length === 0 ? (
                    <div style={S.empty}><p>販売済みデータなし</p></div>
                  ) : (
                    <div style={S.cardGrid}>
                      {sold.map(item => (
                        <SoldCard key={item.id} item={item} onDelete={deleteSold} onRestore={restoreSold} />
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* 売上分析タブ */}
            {tab === "bunseki" && <BunsekiView sold={sold} stores={stores} />}

            {/* 店舗マスタタブ */}
            {tab === "stores" && <StoreManager stores={stores} onAdd={addStore} onDelete={deleteStore} />}
          </div>
        </div>
      </div>
    </>
  );
}
