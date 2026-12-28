// Cá Chef – gợi ý bữa trưa, tối theo thời tiết Phan Rang và mùa vụ (hôm nay, ngày mai), giao diện cho điện thoại.
const LAT = 11.56, LON = 108.99;
const WEATHER_URL = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
  "&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m" +
  "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum," +
  "precipitation_probability_max,wind_speed_10m_max,uv_index_max" +
  "&timezone=Asia%2FHo_Chi_Minh&forecast_days=6"; // hôm nay + 5 ngày: gợi ý đi chợ theo thời tiết mấy ngày tới
// Món thực có trong bữa mỗi ngày (bữa cuối cùng sau khi Đổi/chọn) – dùng chống lặp. Khóa cũ cachef.history ghi cả
// món chỉ hiện lúc bấm Đổi nên trừ điểm nhầm (gần hết rau xanh bị coi là "vừa ăn"); không đọc nữa.
const HISTORY_KEY = "cachef.da_an";
const CHON_KEY = "cachef.chon";

const LABEL = {
  loai: { mon_chinh: "Món chính", canh: "Canh", goi: "Gỏi", lau: "Lẩu", an_vat: "Ăn vặt", trang_mieng: "Tráng miệng", do_uong: "Đồ uống" },
  nhiet: { mat: "Mát", am: "Ấm", nong: "Nóng" },
  do_nang: { nhe: "Nhẹ bụng", nang: "No lâu" },
  dau_mo: { it: "Ít dầu", vua: "Dầu vừa", nhieu: "Nhiều dầu" },
  do_kho: { de: "Dễ", vua: "Vừa", kho: "Khó" },
  vai_mam: { man: "Món mặn", rau: "Món rau", canh: "Canh", mot_to: "Món một tô (sáng)", lau: "Lẩu", nuong: "Bữa nướng",
    trang_mieng: "Tráng miệng, chè", do_uong: "Đồ uống", an_vat: "Ăn vặt", dua_kem: "Dưa, đồ ăn kèm" },
};

const S = { data: null, weather: null, ing: {}, prices: {}, ingByDish: {}, nhan: {}, query: "", ranked: [], rankedTomorrow: [], meals: [null, null], shown: [{ trua: new Set(), toi: new Set() }, { trua: new Set(), toi: new Set() }], servings: {}, chon: {}, anh: {}, bq: {} };

// Món đã chọn trong bữa (giữ nguyên khi bấm Đổi các món còn lại), lưu theo ngày để tải lại trang vẫn còn.
function readChon() {
  try { return JSON.parse(localStorage.getItem(CHON_KEY) || "{}"); } catch { return {}; }
}
// Giữ trong phiên (S.chon) là chính; localStorage chỉ để tải lại trang vẫn còn.
function chonOf(day) {
  const ngay = dayStr(day);
  if (!S.chon[ngay]) {
    const k = readChon()[ngay] || {};
    S.chon[ngay] = { trua: new Set(k.trua || []), toi: new Set(k.toi || []), bo: { trua: new Set(k.bo?.trua || []), toi: new Set(k.bo?.toi || []) }, du: [k.du || []].flat() };
  }
  S.chon[ngay].bo ||= { trua: new Set(), toi: new Set() };
  S.chon[ngay].du ||= [];
  return S.chon[ngay];
}
function saveChon(day, chon) {
  S.chon[dayStr(day)] = chon;
  try {
    // Giữ món đã chọn 14 ngày: lịch sử ăn dùng để biết ngày đã qua ăn món nào (món không ✓ coi như ăn ngoài).
    const all = readChon(), tu = dayStr(-14);
    for (const d of Object.keys(all)) if (d < tu) delete all[d];
    all[dayStr(day)] = { trua: [...chon.trua], toi: [...chon.toi], ...(chon.bo?.trua.size || chon.bo?.toi.size ? { bo: { trua: [...chon.bo.trua], toi: [...chon.bo.toi] } } : {}), ...(chon.du?.length ? { du: chon.du } : {}) };
    ghiLS(CHON_KEY, all);
  } catch { /* trình duyệt chặn lưu: lựa chọn chỉ còn trong phiên này */ }
}
// Món đã chọn của một ngày, lấy từ danh sách đã chấm điểm (bỏ qua mã không còn trong dữ liệu).
function monDaChon(ranked, day) {
  const k = chonOf(day), tim = (ma) => ranked.find((d) => d.ma_mon === ma);
  return { trua: [...new Set([...k.trua, ...(k.du || [])])].map(tim).filter(Boolean), toi: [...k.toi].map(tim).filter(Boolean), bo: k.bo, du: k.du || [] };
}
// Bữa đang hiện (sau khi bấm Đổi) và các món đã xem, lưu theo ngày để F5 không gợi ý lại từ đầu.
const BUA_KEY = "cachef.bua";
function saveBua(day) {
  const m = S.meals[day];
  if (!m) return;
  try {
    const all = JSON.parse(localStorage.getItem(BUA_KEY) || "{}"), giu = new Set([dayStr(0), dayStr(1)]);
    for (const d of Object.keys(all)) if (!giu.has(d)) delete all[d];
    const ma = (l) => l.map((d) => d.ma_mon);
    all[dayStr(day)] = { trua: ma(m.trua), toi: ma(m.toi), lau: m.lau, du: m.du, pho: m.pho, kem: m.kem,
      shown: { trua: [...S.shown[day].trua], toi: [...S.shown[day].toi] } };
    ghiLS(BUA_KEY, all);
  } catch { /* chặn lưu: F5 sẽ gợi ý lại */ }
}
// Khôi phục bữa đã lưu nếu mọi món còn trong dữ liệu; không thì null để ghép bữa mới.
function readBua(ranked, day) {
  try {
    const b = JSON.parse(localStorage.getItem(BUA_KEY) || "{}")[dayStr(day)];
    if (!b) return null;
    const tim = (ma) => ranked.find((d) => d.ma_mon === ma);
    const trua = b.trua.map(tim), toi = b.toi.map(tim);
    if (!monChinhBua(trua).length || !monChinhBua(toi).length || [...trua, ...toi].some((d) => !d)) return null;
    S.shown[day] = { trua: new Set(b.shown?.trua || []), toi: new Set(b.shown?.toi || []) };
    return { trua, toi, lau: !!b.lau, du: [b.du || []].flat(), pho: b.pho || null, kem: b.kem || null };
  } catch { return null; }
}
const $app = document.getElementById("app");
// Bỏ dấu tiếng Việt để tìm kiếm không cần gõ dấu.
const plain = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
const hasRecipe = (d) => String(d.cach_lam ?? "").trim() !== "";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// Ngày hôm nay giờ Việt Nam – định dạng theo múi giờ khá chậm và bị gọi hàng nghìn lần mỗi lượt chấm điểm: nhớ trong 1 phút.
let homNay = { phut: -1, ngay: "" };
const today = () => {
  const p = Math.floor(Date.now() / 60000);
  if (p !== homNay.phut) homNay = { phut: p, ngay: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }) };
  return homNay.ngay;
};
// Ngày (YYYY-MM-DD, giờ Việt Nam) cách hôm nay `i` ngày; tháng tương ứng.
// Nhớ theo ngày hôm nay (gọi hàng nghìn lần mỗi lượt chấm điểm).
let _dayStr = { ngay: "", kq: {} };
const dayStr = (i = 0) => {
  const t = today();
  if (_dayStr.ngay !== t) _dayStr = { ngay: t, kq: {} };
  return _dayStr.kq[i] ??= new Date(Date.parse(t) + i * 86400000).toISOString().slice(0, 10);
};
const month = (i = 0) => Number(dayStr(i).slice(5, 7));

// ---------- Dữ liệu ----------
// Mở app nhanh: dữ liệu, thời tiết, đồng bộ đều dùng bản đã lưu trên máy để hiện ngay, cập nhật ngầm sau rồi vẽ lại.
// - data.json theo mã phiên bản lần trước (service worker trả từ bộ nhớ), song song hỏi version.json; có bản mới thì tải và vẽ lại.
// - Thời tiết lưu 6 giờ (cùng ngày); chưa có thì chờ tối đa 1,5 giây.
// - Đồng bộ trong nhà (Apps Script trả lời mất ~3 giây) chạy ngầm, máy khác có sửa thì vẽ lại.
const VER_KEY = "cachef.ver", TT_KEY = "cachef.thoi_tiet";
const docLS1 = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const ghiLS1 = (k, v) => { try { localStorage.setItem(k, v); } catch { /* chặn lưu */ } };
const layVer = () => fetch(`version.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => r.json()).then((x) => x.v || "").catch(() => "");
async function taiDuLieu() {
  let moi = false;
  try { moi = !!sessionStorage.getItem("cachef.tai_lai"); sessionStorage.removeItem("cachef.tai_lai"); } catch { /* chặn lưu */ }
  const cu = moi ? "" : docLS1(VER_KEY);
  if (cu) { // có bản đã lưu: dùng ngay, kiểm tra phiên bản ngầm
    S.ver = cu; S.kiemVer = layVer();
    const d = await fetch(`data.json?v=${cu}`).then((r) => r.json()).catch(() => null);
    if (d) return d;
  }
  const v = moi ? "" : await layVer();
  S.ver = v; S.kiemVer = null;
  if (v) ghiLS1(VER_KEY, v);
  return fetch(v ? `data.json?v=${v}` : `data.json?t=${Date.now()}`).then((r) => r.json());
}
function docThoiTiet() {
  try { const x = JSON.parse(docLS1(TT_KEY) || "null"); return x && x.ngay === today() && Date.now() - x.luc < 6 * 3600e3 ? x.w : null; } catch { return null; }
}
const taiThoiTiet = () => fetch(WEATHER_URL).then((r) => r.json()).then((w) => {
  if (w?.daily) ghiLS1(TT_KEY, JSON.stringify({ luc: Date.now(), ngay: today(), w }));
  return w?.daily ? w : null;
}).catch(() => null);
const choToiDa = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), ms))]);
function apDungDuLieu(data) {
  S.data = data; S.monMa = null; S.ing = {}; S.prices = {}; S.ingByDish = {}; S.nhan = {}; S.anh = {}; S.bq = {};
  for (const n of data.nguyen_lieu) {
    n.thang = Array.from({ length: 12 }, (_, i) => Number(n[`T${i + 1}`]) || 0);
    S.ing[n.ma] = n;
  }
  if (S.ing.mang_rung) S.ing.mang_rung.ten = "Măng tươi (măng rừng)"; // măng rừng, măng tươi, măng luộc… quy về một loại
  for (const p of data.gia_go) S.prices[p.ma_nguyen_lieu] = p;
  for (const r of data.mon_nguyen_lieu) (S.ingByDish[r.ma_mon] ??= []).push(r);
  for (const r of data.mon_nhan || []) S.nhan[r.ma_mon] = r;
  for (const r of data.anh_mon || []) if (r.anh_id) S.anh[r.ma_mon] = r;
  for (const r of data.bi_quyet || []) S.bq[r.ma] = r;
  // "between" là khoảng nửa mở [a, b): R16 ghi 28-30 để hở 30–31°C (R04 bắt đầu từ 31) – nối liền lại.
  for (const r of data.quy_tac || []) if (r.ma === "R16" && String(r.nguong) === "28-30") r.nguong = "28-31";
  for (const kho of [_keys, _keysAll, _damNL]) for (const k of Object.keys(kho)) delete kho[k];
}
// Vẽ lại sau khi có dữ liệu mới (trừ khi đang nấu từng bước hoặc đang gõ tìm).
function veLai() {
  if (location.hash.startsWith("#/nau/") || document.activeElement?.tagName === "INPUT") return;
  headerBar(); route();
}
// Làm lại từ đầu một lần trên mỗi máy (mốc DB_MOC ở dong_bo.js): xóa lịch sử gợi ý, món đã chọn, bữa đã lên trên máy.
function lamLai() {
  try {
    if (localStorage.getItem("cachef.lam_lai") === String(DB_MOC)) return;
    for (const [k, ten] of Object.entries(DB_TEN)) if (DB_LAM_LAI.has(ten)) localStorage.removeItem(k);
    const cfg = dbCfg();
    for (const p of Object.keys(cfg.cho)) if (DB_LAM_LAI.has(p.split("/")[0])) delete cfg.cho[p]; // không gửi lại mục cũ
    dbLuu();
    localStorage.setItem("cachef.lam_lai", String(DB_MOC));
  } catch { /* chặn lưu: không có gì để xóa */ }
}
async function load() {
  lamLai();
  const ttCu = docThoiTiet();
  const ttMoi = taiThoiTiet();
  const [data, weather] = await Promise.all([taiDuLieu(), ttCu || choToiDa(ttMoi, 1500)]);
  apDungDuLieu(data);
  S.weather = weather;
  khoiTaoBua();
  DB.onDoi = () => { // máy khác vừa sửa: đọc lại dữ liệu, vẽ lại trang (trừ khi đang nấu từng bước)
    S.tuLanh = null; S.dg = null; S.dc = null; S.cd = null; S.chon = {};
    khoiTaoBua();
    veLai(); // không vẽ lại khi đang gõ (mất chữ đang tìm)
  };
  dbTuDong();
  // App để mở qua nửa đêm (PWA giữ trong bộ nhớ): sang ngày mới thì tải lại để dựng bữa theo ngày mới,
  // tránh ghi bữa hôm qua vào ngày hôm nay. Đang nấu từng bước thì đợi nấu xong.
  S.ngayMo = today();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sangNgay(); });
  setInterval(() => { if (document.activeElement?.tagName !== "INPUT") sangNgay(); }, 60000);
  // Cập nhật ngầm sau khi đã hiện trang.
  setTimeout(async () => {
    if (dbBat()) { const doi = await dbKeo(); if (doi) DB.onDoi(); }
  }, 0);
  if (ttCu || !weather) ttMoi.then((w) => { if (w) { S.weather = w; S.tuLanh = null; khoiTaoBua(); veLai(); } });
  if (S.kiemVer) S.kiemVer.then(async (v) => {
    if (!v || v === S.ver) return;
    const d = await fetch(`data.json?v=${v}`).then((r) => r.json()).catch(() => null);
    if (!d) return;
    ghiLS1(VER_KEY, v); S.ver = v; S.dm = null;
    apDungDuLieu(d); khoiTaoBua(); veLai();
  });
  else if (S.ver) ghiLS1(VER_KEY, S.ver);
  document.getElementById("foot").innerHTML =
    `Dữ liệu: ${data.source === "sheet" ? "Google Sheet" : "file CSV"} (${esc(data.fetched_at)})` +
    `${data.error ? " – Sheet lỗi, đang dùng CSV" : ""} · Thời tiết: Open-Meteo · ` +
    `<a href="#" id="refresh">Tải lại dữ liệu</a> · <a href="#/dong-bo">☁ Đồng bộ${dbBat() ? " (đang bật)" : ""}</a> · <a href="#/ba-bau">🤰 Bà bầu</a>`;
  document.getElementById("refresh").onclick = (e) => {
    e.preventDefault();
    try { sessionStorage.setItem("cachef.tai_lai", "1"); } catch { /* chặn lưu */ }
    location.reload();
  };
}

// Bữa hôm nay, ngày mai: bữa đã lưu (của máy này hoặc máy khác trong nhà) hoặc ghép mới.
function khoiTaoBua() {
  S.shown = [{ trua: new Set(), toi: new Set() }, { trua: new Set(), toi: new Set() }];
  S.ranked = rankDishes(0);
  S.meals[0] = readBua(S.ranked, 0) || pickMeals(S.ranked, 0, monDaChon(S.ranked, 0));
  saveBua(0);
  recordHistory(mealDishes(S.meals[0]).map((d) => d.ma_mon));
  S.rankedTomorrow = rankDishes(1); // sau recordHistory để không gợi ý lại món của hôm nay
  S.meals[1] = readBua(S.rankedTomorrow, 1) || pickMeals(S.rankedTomorrow, 1, monDaChon(S.rankedTomorrow, 1));
  saveBua(1);
}

// Giá trị mùa của 1 hoặc nhiều mã (a|b): lấy cao nhất.
function seasonOf(codes, m = month()) {
  const vals = String(codes || "").split("|").filter(Boolean).map((c) => S.ing[c]?.thang[m - 1] ?? 1);
  return vals.length ? Math.max(...vals) : 1;
}

// ---------- Phản hồi của gia đình (lưu trên máy) ----------
// { ma_mon: { nau: ["YYYY-MM-DD", ...], y: 1 (ngon) | -1 (không hợp) | 0, tim: true (yêu thích) } }
const DG_KEY = "cachef.danh_gia";
function danhGia() {
  if (!S.dg) { try { S.dg = JSON.parse(localStorage.getItem(DG_KEY) || "{}"); } catch { S.dg = {}; } }
  return S.dg;
}
const dgMon = (ma) => (S.memo?.dg || danhGia())[ma] || {};
function saveDanhGia(ma, sua) {
  const all = danhGia();
  all[ma] = { ...(all[ma] || {}), ...sua };
  if (all[ma].nau) all[ma].nau = [...new Set(all[ma].nau)].sort().slice(-20);
  try { ghiLS(DG_KEY, all); } catch { /* chặn lưu: chỉ giữ trong phiên */ }
  // Chấm lại điểm để lần gợi ý sau phản ánh ngay; bữa đang hiện giữ nguyên.
  S.ranked = rankDishes(0);
  S.rankedTomorrow = rankDishes(1);
}
const THUOC_BAC_CACH_NGAY = 14, RAU_CACH_NGAY = 4, NUONG_CACH_NGAY = 2;
// Nguyên liệu quyết định món: trái mùa (lịch tháng = 0) thì món khó nấu đúng vị dù là nguyên liệu phụ.
const NL_QUYET_DINH = { sau: "dùng sấu ngâm hoặc sấu đông lạnh", mang_rung: "dùng măng muối hoặc măng khô", sau_dau: "", thien_ly: "" };
function quyetDinhTraiMua(dish, m) {
  const ma = new Set((S.ingByDish[dish.ma_mon] || []).filter((r) => r.vai_tro !== "gia_vi")
    .flatMap((r) => String(r.ma_nguyen_lieu || "").split("|")).filter((c) => c in NL_QUYET_DINH && S.ing[c]?.thang[m - 1] === 0));
  return [...ma].map((c) => [c, NL_QUYET_DINH[c]]);
}
const laNuong = (d) => cachNau(d) === "nuong" || vaiOf(d) === "nuong";
// Có món nướng trong NUONG_CACH_NGAY ngày trước ngày `day` (theo lịch sử gợi ý và món đã nấu).
function ganNuong(day) {
  if (S.memo) return (S.memo.nuong ??= {})[day] ??= ganNuong0(day);
  return ganNuong0(day);
}
function ganNuong0(day) {
  const ref = dayStr(day), tu = dayStr(day - NUONG_CACH_NGAY), mon = Object.fromEntries(S.data.mon_an.map((m) => [m.ma_mon, m]));
  const coNuong = (ma) => mon[ma] && laNuong(mon[ma]);
  if (Object.entries(readHistory()).some(([d, l]) => d >= tu && d < ref && l.some(coNuong))) return true;
  return Object.entries(danhGia()).some(([ma, x]) => coNuong(ma) && (x.nau || []).some((d) => d >= tu && d < ref));
}
const DIEM_DG = { ngon: 2, khongHop: -6, tim: 1 };

// ---------- Chấm điểm ----------
// Số ngày từ lần món có trong bữa gần nhất trước ngày `ref` (ngày mai thì tính cả món gợi ý hôm nay).
// Lịch sử ăn: ngày đã qua (từ LICH_SU_TU) chỉ tính món đã ✓ (chốt) – bữa không ✓ món nào coi như ăn ngoài,
// hôm sau món đó vẫn gợi ý lại được. Hôm nay, ngày mai: tính cả món đang gợi ý (để không ghép trùng khi lên bữa).
// Ngày trước LICH_SU_TU giữ như cũ (lúc đó chưa lưu món đã chọn của ngày đã qua).
const LICH_SU_TU = "2026-10-16";
function readHistory() {
  if (S.memo?.hist) return S.memo.hist;
  let h;
  try { h = JSON.parse(localStorage.getItem(HISTORY_KEY) || "{}") || {}; } catch { return {}; }
  const t = today(), chon = readChon();
  for (const [d, list] of Object.entries(h)) {
    if (d >= t || d < LICH_SU_TU) continue;
    const c = chon[d] || {}, an = new Set([...(c.trua || []), ...(c.toi || []), ...[c.du || []].flat()]);
    h[d] = list.filter((ma) => an.has(ma));
  }
  return h;
}

function daysSinceSuggested(ma, ref = today()) {
  const hist = readHistory();
  const t = new Date(ref);
  let best = Infinity;
  for (const [date, list] of Object.entries(hist)) {
    if (date >= ref || !list.includes(ma)) continue;
    best = Math.min(best, Math.round((t - new Date(date)) / 86400000));
  }
  for (const date of dgMon(ma).nau || []) // món đã nấu cũng tính là vừa ăn
    if (date < ref) best = Math.min(best, Math.round((t - new Date(date)) / 86400000));
  return best;
}

function recordHistory(list) {
  try {
    const hist = JSON.parse(localStorage.getItem(HISTORY_KEY) || "{}");
    hist[today()] = [...new Set(list)]; // bữa hiện tại của hôm nay (đè lên lần trước)
    const keep = Object.keys(hist).sort().slice(-14);
    ghiLS(HISTORY_KEY, Object.fromEntries(keep.map((k) => [k, hist[k]])));
  } catch {}
}

function compare(x, op, ng) {
  if (op === "between") {
    const [a, b] = String(ng).split("-").map(Number);
    return x >= a && x < b;
  }
  ng = Number(ng);
  return { ">=": x >= ng, "<=": x <= ng, ">": x > ng, "<": x < ng, "=": x === ng }[op] ?? false;
}

// Quy tắc thời tiết khớp với dự báo của ngày thứ `i` (0 = hôm nay, 1 = ngày mai).
function weatherRulesHit(i = 0) {
  const d = S.weather?.daily;
  if (!d || d.time.length <= i) return [];
  const w = Object.fromEntries(Object.keys(d).map((k) => [k, d[k][i]]));
  if (w.temperature_2m_max != null) w.temperature_2m_max = Math.round(w.temperature_2m_max); // so như số hiển thị (31° là 31)
  return S.data.quy_tac.filter((r) => {
    if (!(r.bien in w) || !compare(w[r.bien], r.toan_tu, r.nguong)) return false;
    // R09: khả năng mưa cao chỉ tính khi chưa đủ mưa để kích hoạt quy tắc "Có mưa".
    if (r.bien === "precipitation_probability_max" && w.precipitation_sum >= 3) return false;
    return true;
  });
}

// ---------- Bà bầu ----------
// Cài đặt gia đình (đồng bộ giữa các máy): { bau: "YYYY-MM-DD" – ngày bắt đầu tuần 0 của thai kỳ }.
// Quy tắc theo nguồn: Vinmec (3 tháng đầu, trà), NHS (thực phẩm nên tránh), FDA (cá theo mức thủy ngân).
const CD_KEY = "cachef.cai_dat";
const NGUON_BAU = {
  vinmec: ["Vinmec – thực phẩm cân nhắc 3 tháng đầu", "https://www.vinmec.com/vi/tin-tuc/thong-tin-suc-khoe/san-phu-khoa-va-ho-tro-sinh-san/thuc-pham-nen-can-nhac-khi-trong-giai-doan-mang-thai-3-thang-dau/"],
  vinmec2: ["Vinmec – mang thai 3 tháng đầu nên và không nên ăn gì", "https://www.vinmec.com/vie/bai-viet/mang-thai-3-thang-dau-nen-va-khong-nen-gi-vi"],
  tamanh: ["BV Tâm Anh – bầu ăn khổ qua được không", "https://tamanhhospital.vn/bau-an-kho-qua-duoc-khong/"],
  pharmacity: ["Pharmacity – bà bầu kiêng ăn gì", "https://www.pharmacity.vn/ba-bau-kieng-an-gi-2.htm"],
  longchau: ["Long Châu – thực phẩm mẹ nên kiêng 3 tháng đầu", "https://nhathuoclongchau.com.vn/bai-viet/nhung-loai-thuc-pham-me-nen-kieng-trong-3-thang-dau-de-tranh-di-tat-thai-nhi-46194.html"],
  tra: ["Vinmec – uống trà khi mang thai", "https://www.vinmec.com/vi/tin-tuc/thong-tin-suc-khoe/dinh-duong/uong-tra-co-toan-khi-mang-thai-khong/"],
  nhs: ["NHS – foods to avoid in pregnancy", "https://www.nhs.uk/pregnancy/keeping-well/foods-to-avoid/"],
  fda: ["FDA – advice about eating fish", "https://www.fda.gov/food/consumers/advice-about-eating-fish"],
};
function caiDat() {
  if (!S.cd) { try { S.cd = JSON.parse(localStorage.getItem(CD_KEY) || "{}") || {}; } catch { S.cd = {}; } }
  return S.cd;
}
function luuCaiDat() {
  try { ghiLS(CD_KEY, caiDat()); } catch { /* chặn lưu: chỉ giữ trong phiên */ }
  S.ranked = rankDishes(0); S.rankedTomorrow = rankDishes(1);
}
// Tuần thai của ngày `day` (null khi không bật hoặc đã quá 42 tuần); dau: 3 tháng đầu (dưới 13 tuần).
function bau(day = 0) {
  const t = caiDat().bau;
  if (!t) return null;
  const tuan = Math.floor((Date.parse(dayStr(day)) - Date.parse(t)) / 864e5 / 7);
  return tuan >= 0 && tuan <= 42 ? { tuan, dau: tuan < 13 } : null;
}
// Lưu ý cho bà bầu của một món: muc "tranh" (không gợi ý, chọn tay thì cảnh báo) hoặc "han_che".
function luuYBau(d, day = 0) {
  const b = bau(day);
  if (!b || !d) return [];
  const out = [], rows = S.ingByDish[d.ma_mon] || [], ten = String(d.ten_mon).toLowerCase();
  const coRow = (re) => rows.some((r) => re.test(String(r.ten_hien_thi || "").toLowerCase()));
  const nlc = String(d.nguyen_lieu_chinh || "").split("|");
  const co = (c) => nlc.includes(c) || rows.some((r) => String(r.ma_nguyen_lieu || "").split("|").includes(c));
  const chinh = (c) => nlc.includes(c) || rows.some((r) => r.vai_tro === "chinh" && String(r.ma_nguyen_lieu || "").split("|").includes(c));
  const them = (muc, ly, nguon, diem) => out.push({ muc, ly, nguon, diem });
  // Rượu, bia: món mang tên rượu/bia/vang thì tránh; nấu bằng vang đỏ, bia thì hạn chế (thay bằng nước);
  // chút rượu trắng khử mùi tanh chỉ ghi chú (có thể bỏ).
  if (/rượu|(^|\s)bia(\s|$)|(sốt|xốt) vang/.test(ten)) them("tranh", "có rượu, bia (đồ uống có cồn)", ["nhs", "vinmec"]);
  else if (coRow(/vang|(^|\s)bia(\s|$)|brandy/)) them("han_che", "nấu với vang hoặc bia – thay bằng nước", ["nhs", "vinmec"]);
  else if (coRow(/rượu/)) them("ghi_chu", "có chút rượu khử mùi – có thể bỏ", ["nhs"]);
  const SONG = /(^|\s)tái(\s|$)|gỏi cá|sushi|sashimi|lòng đào|hàu sống|tiết canh/;
  if (SONG.test(ten) || coRow(SONG)) them("tranh", "thịt, cá, trứng sống hoặc tái", ["nhs", "vinmec"]);
  const GAN = /(^|\s)gan(\s|,|$)|pate|pa tê/;
  if (GAN.test(ten) || coRow(GAN)) them("tranh", "gan, pate (vitamin A quá nhiều)", ["nhs"]);
  else if (co("long_ga")) them("han_che", "lòng gà – bỏ phần gan (vitamin A quá nhiều)", ["nhs"]);
  if (/thuốc bắc|(^|\s)sâm(\s|$)|đương quy|cam thảo/.test(ten) || coRow(/thuốc bắc|đương quy|cam thảo/))
    them("tranh", "thuốc bắc, thảo dược (thường có cam thảo) – hỏi bác sĩ trước", ["nhs", "tra"]);
  if (co("ca_ngu_dd")) them("tranh", "cá ngừ đại dương nhiều thủy ngân", ["fda", "vinmec"]);
  else if (["ca_thu", "ca_ngu_o", "ca_ngu_soc_dua"].some(co)) them("han_che", "cá thu, cá ngừ: tối đa 1 bữa/tuần (thủy ngân)", ["fda", "vinmec"]);
  if (b.dau) {
    if (/đu đủ xanh|gỏi đu đủ/.test(ten) || chinh("du_du")) them("tranh", "đu đủ xanh (3 tháng đầu)", ["vinmec"]);
    else if (coRow(/đu đủ xanh/)) them("han_che", "có đu đủ xanh – 3 tháng đầu nên bỏ", ["vinmec"]);
    if (chinh("thom")) them("tranh", "dứa (3 tháng đầu)", ["vinmec"]);
    else if (co("thom") || coRow(/(^|\s)dứa/)) them("han_che", "có dứa – 3 tháng đầu nên bỏ dứa khi nấu", ["vinmec"]);
    if (/chùm ngây/.test(ten) || coRow(/chùm ngây/)) them("tranh", "rau chùm ngây (3 tháng đầu)", ["vinmec"]);
    // Chủ nhà chọn hạn chế (nguồn chưa thống nhất): cua, khổ qua, rau ngót, rau răm – nguyên liệu chính trừ mạnh, phụ thì nên bỏ.
    for (const [ma, re, tenNl, nguon] of [[["cua_dong", "cua_bien", "ghe"], /(^|\s)(cua|ghẹ)(\s|$)/, "cua, ghẹ", "vinmec"],
      [["kho_qua"], /khổ qua|mướp đắng/, "khổ qua", "tamanh"], [["rau_ngot"], /rau ngót/, "rau ngót", "pharmacity"], [[], /rau răm/, "rau răm", "longchau"]]) {
      if (ma.some(chinh) || re.test(ten.replace(/nấm càng cua/g, ""))) them("han_che", `${tenNl}: hạn chế trong 3 tháng đầu`, [nguon], -5);
      else if (ma.some(co) || rows.some((r) => re.test(String(r.ten_hien_thi || "").toLowerCase().replace(/nấm càng cua/g, "")))) them("han_che", `có ${tenNl} – 3 tháng đầu nên bỏ`, [nguon], -1);
    }
    if (co("dua_cai_chua") || co("mang_chua") || /muối chua|muối xổi|kim chi/.test(ten)) them("han_che", "đồ muối chua (nitrit) – hạn chế", ["vinmec"]);
  }
  return out;
}
// Món tốt cho bà bầu (Vinmec): rau xanh thẫm, măng tây (axit folic), thịt bò (sắt), cá hồi (omega-3, vitamin D).
const totChoBau = (d) => ["man", "rau", "canh"].includes(vaiOf(d)) &&
  (coRauXanh(d) || chinhCua(d).some((c) => ["mang_tay", "thit_bo", "ca_hoi"].includes(c)));

function scoreDish(dish, weatherHits, day = 0) {
  let score = 0;
  const reasons = [];
  for (const r of weatherHits) {
    const [field, val] = String(r.ap_dung_cho).split("=");
    if (dish[field] === val) {
      score += Number(r.diem);
      reasons.push({ text: r.ten, diem: Number(r.diem) });
    }
  }
  const season = seasonOf(dish.nguyen_lieu_chinh, month(day));
  const since = daysSinceSuggested(dish.ma_mon, dayStr(day));
  for (const r of S.data.quy_tac) {
    let hit = false;
    if (r.bien === "lich_thang") hit = compare(season, r.toan_tu, r.nguong);
    else if (r.bien === "so_ngay_tu_lan_cuoi") hit = compare(since, r.toan_tu, r.nguong);
    if (hit) {
      score += Number(r.diem);
      reasons.push({ text: r.ten, diem: Number(r.diem) });
    }
  }
  // Chống lặp theo tuần: ngoài quy tắc "vừa gợi ý" (≤3 ngày) trên Sheet, trừ dần đến 14 ngày.
  const them = (text, diem) => { score += diem; reasons.push({ text, diem }); };
  if (since > 3 && since <= 7) them("Đã gợi ý trong tuần", -2);
  else if (since > 7 && since <= 14) them("Đã gợi ý 2 tuần qua", -1);
  const dg = dgMon(dish.ma_mon);
  if (dg.y === 1) them("Nhà khen ngon", DIEM_DG.ngon);
  if (dg.y === -1) them("Nhà thấy không hợp", DIEM_DG.khongHop);
  if (dg.tim) them("Yêu thích", DIEM_DG.tim);
  // Món rau dễ lặp (nhất là ngày nóng, ít món rau mát): trừ thêm trong 4 ngày.
  if (vaiOf(dish) === "rau" && since <= RAU_CACH_NGAY) them("Món rau vừa ăn", -4);
  // Món nướng (mọi vai: sườn nướng, cừu nướng, bữa nướng): 2 ngày gần nhất đã có món nướng thì trừ mạnh.
  if (laNuong(dish) && ganNuong(day)) them(`Vừa ăn nướng trong ${NUONG_CACH_NGAY} ngày`, -6);
  // Nguyên liệu quyết định món (sấu, măng tươi...) trái mùa – kể cả khi là nguyên liệu phụ: trừ điểm, ghi cách thay.
  for (const [c, thay] of quyetDinhTraiMua(dish, month(day))) them(`${S.ing[c].ten} trái mùa${thay ? ` – ${thay}` : ""}`, -3);
  // Đa dạng theo 7 ngày trước (lịch sử gợi ý): đạm, nguyên liệu đạm, cách nấu; món khác khẩu vị Bắc.
  const tk = thongKeTuan(day), vai = vaiOf(dish), dam = damOf(dish);
  if (vai === "man" && DAM_QUANH_NAM.has(dam) && season === 1) them("Đạm có quanh năm", 1); // không thua đồ "đang rộ" chỉ vì lịch mùa
  if (vai === "man" && DAM_TEN[dam]) {
    const n = tk.dam[dam] || 0;
    const tran = DAM_TRAN[dam] || 2; // heo, cá là đạm chính của bữa cơm Bắc: được nhiều hơn trong tuần
    if (n > tran) them(`Tuần này đã ăn ${n} món ${DAM_TEN[dam]}`, -Math.min(3, n - tran));
    else if (!n) them(`Tuần này chưa ăn ${DAM_TEN[dam]}`, 1);
    for (const c of chinhCua(dish)) if (NHOM_DAM_NL.has(S.ing[c]?.nhom) && (tk.nl[c] || 0) >= 2) { them(`Tuần này đã ăn ${S.ing[c].ten.toLowerCase()} ${tk.nl[c]} lần`, -2); break; }
  }
  if ((vai === "man" || vai === "rau") && tk.tong >= 6) {
    const c = cachNau(dish), n = tk.cach[c] || 0;
    if (CACH_TEN[c] && n / tk.tong > 0.3) them(`Tuần này nhiều món ${CACH_TEN[c]}`, -1);
  }
  if (NGOAI_VI.test(dish.ten_mon)) them("Khác khẩu vị Bắc", -2);
  if (bau(day)) {
    for (const x of luuYBau(dish, day)) {
      if (x.muc === "tranh") them(`🤰 Bầu nên tránh: ${x.ly}`, -20);
      else if (x.muc === "ghi_chu") continue;
      else if (/cá thu/.test(x.ly)) them(`🤰 ${x.ly}`, chinhCua(dish).some((c) => tk.nl[c]) ? -6 : -1);
      else them(`🤰 ${x.ly}`, x.diem ?? -2);
    }
    if (totChoBau(dish)) them("🤰 Tốt cho bà bầu", 1);
  }
  // Món thuốc bắc (bồi bổ): cách nhau ít nhất 14 ngày – khoảng 2 lần/tháng.
  if (/thuốc bắc/i.test(dish.ten_mon) && since <= THUOC_BAC_CACH_NGAY) them(`Món thuốc bắc: ${THUOC_BAC_CACH_NGAY} ngày mới ăn lại`, -20);
  // Lẩu, nướng là bữa quây quần: ưu tiên tối thứ 6, thứ 7, chủ nhật.
  if (MOT_NOI.includes(vaiOf(dish)) && [0, 5, 6].includes(new Date(dayStr(day) + "T00:00:00Z").getUTCDay())) them("Cuối tuần, cả nhà quây quần", 3);
  const kho = khoMuaCua(dish, S.nmKho);
  if (kho.length) them(`Nguyên liệu khó mua: ${kho.join(", ")}`, -4);
  // Đồ có sẵn trong tủ (mua về rồi nấu theo tủ): món dùng hết nguyên liệu chính trong tủ +3, dùng một phần +1; có thứ sắp quá hạn thêm +2.
  // Đồ ngăn mát còn 2–3 ngày: +1 để kịp xoay vòng trước khi tới hạn.
  const c = chinhCua(dish), co = c.filter((x) => { const m = trongTu(x); return m && !S.memo?.dungNay?.has(m); });
  if (co.length) {
    them(co.length === c.length ? "Có sẵn trong tủ" : "Có một phần trong tủ", co.length === c.length ? 3 : 1);
    if (co.some((x) => canDungSom(trongTu(x)))) them("Đồ trong tủ cần dùng sớm", 2);
    else if (co.some((x) => { const h = hanTL(trongTu(x)); return h && !h.da && h.con >= 0 && h.con <= 3; })) them("Đồ trong tủ nên dùng trong vài ngày", 1);
  }
  return { ...dish, score, reasons, season };
}

// Xáo theo ngày: món chênh nhau dưới XAO_DIEM điểm đổi chỗ cho nhau mỗi ngày, để món sát điểm cũng được lên.
const XAO_DIEM = 1.5;
function dayHash(s, day = 0) {
  let h = 0;
  for (const c of dayStr(day) + s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
}

// Tên nguyên liệu gọn như trang chấm Nguyên liệu (scripts/de_xuat/danh_muc_mnmn.py chuan): bỏ cách sơ chế, thương hiệu, cỡ.
function chuanNl(t) {
  let s = String(t || "").toLowerCase().trim().split(/[(,/:;+]| - | – |\bhoặc\b|\svà\s/)[0];
  s = s.replace(/\b(lisa|aji-ngon|aji-no-moto|ajinomoto|aji-quick|phú sĩ|knorr|maggi)\b|®/g, "")
    .replace(/\s(băm|bằm|cắt|xắt|thái|lột|bóc|bỏ|ngâm|luộc|rang|chiên|giã|đập|bào|nạo|xay|nghiền|ép|vắt|sơ chế|làm sạch|phi lê|nguyên miếng|nguyên con|để ráo|trụng|tách)(\s.*)?$/, "")
    .replace(/\s(loại|cỡ|size)(\s.*)?$/, "").replace(/\s+/g, " ").trim();
  return s.replace(/^\d[\d.,/\s]*(g|gr|kg|ml|lít|muỗng canh|muỗng cà phê|quả|trái|củ|cây|bó|con)?\s+/, "");
}
// Món có nguyên liệu chủ nhà chấm "khó mua" (trang Duyệt món › Nguyên liệu).
function khoMuaCua(d, nm) {
  if (!nm) return [];
  const ds = S.data.nl_chuan_mon?.[d.ma_mon] || (S.ingByDish[d.ma_mon] || []).filter((r) => r.vai_tro !== "gia_vi").map((r) => chuanNl(r.ten_hien_thi));
  return [...new Set(ds
    .filter((x) => nm[x]?.v === -1))];
}
// Đa dạng: thống kê món mặn, rau đã gợi ý trong 7 ngày trước ngày đang chấm.
const DAM_TEN = { heo: "thịt heo", ga: "gà", bo: "bò", ca: "cá", hai_san: "hải sản", trung_dau: "trứng, đậu" };
const DAM_QUANH_NAM = new Set(["heo", "ga", "bo", "trung_dau"]);
const DAM_TRAN = { heo: 4, ca: 4 };
const NHOM_DAM_NL = new Set(["thịt", "hải sản", "thủy sản", "trứng"]);
const CACH_TEN = { xao: "xào", chien: "chiên", kho_om: "kho, om", luoc_hap: "luộc, hấp" };
// Món vị vùng khác / nước ngoài (nhà khẩu vị Bắc): vẫn gợi ý được nhưng ít hơn.
const NGOAI_VI = /cajun|hàn quốc|kiểu hàn|thái lan|lẩu thái|pad thái|kho quẹt|kim chi|teriyaki|kiểu nhật|nhật bản|kiểu âu|bbq|phô mai|mayo|nam bộ|miền nam/i;
function thongKeTuan(day) {
  const ref = dayStr(day), memo = S.memo || {};
  if (memo.tk?.ref === ref) return memo.tk;
  const hist = memo.hist || readHistory(), mon = S.monMa ||= Object.fromEntries(S.data.mon_an.map((d) => [d.ma_mon, d]));
  const tk = { ref, dam: {}, nl: {}, cach: {}, tong: 0 };
  for (const [date, list] of Object.entries(hist)) {
    if (date >= ref || (Date.parse(ref) - Date.parse(date)) / 864e5 > 7) continue;
    for (const ma of list) {
      const d = mon[ma]; if (!d) continue;
      const v = vaiOf(d);
      if (v === "man") {
        const dm = damOf(d); if (dm) tk.dam[dm] = (tk.dam[dm] || 0) + 1;
        for (const c of chinhCua(d)) if (NHOM_DAM_NL.has(S.ing[c]?.nhom)) tk.nl[c] = (tk.nl[c] || 0) + 1;
      }
      if (v === "man" || v === "rau") { const c = cachNau(d); tk.cach[c] = (tk.cach[c] || 0) + 1; tk.tong++; }
    }
  }
  if (S.memo) S.memo.tk = tk;
  return tk;
}
function rankDishes(day = 0) {
  const hits = weatherRulesHit(day);
  const nm = nlMuaLS();
  S.nmKho = Object.values(nm).some((x) => x.v === -1) ? nm : null;
  S.memo = { dg: danhGia(), hist: readHistory() }; // đọc localStorage một lần cho cả lượt chấm (hơn 700 món)
  // Chấm cho ngày mai: đồ tươi (ngăn mát) mà bữa hôm nay đã dùng coi như hết, không cộng điểm "có trong tủ" nữa.
  if (day && S.meals?.[0]) S.memo.dungNay = new Set(mealDishes(S.meals[0]).flatMap(doTuCua).filter((c) => !tuLanh()[c]?.da));
  try {
    return S.data.mon_an
      .map((d) => scoreDish(d, hits, day))
      .map((d) => ({ ...d, xep: d.score + XAO_DIEM * ((dayHash(d.ma_mon, day) >>> 0) % 1000) / 1000 }))
      .sort((a, b) => b.xep - a.xep);
  } finally { S.memo = null; }
}

// Bữa một món (lẩu, nướng) là bữa lớn: mỗi loại tối đa 1 lần/7 ngày, hai loại cách nhau ít nhất 3 ngày.
const MOT_NOI = ["lau", "nuong"];
const motNoi = (d) => MOT_NOI.includes(vaiOf(d));
const LAU_CACH_NGAY = 7, MOT_NOI_CACH_NGAY = 3;
function ganDay(day, vai, soNgay) {
  // Theo vai món như motNoi (ba rọi nướng là món mặn trong bữa cơm, không tính là bữa nướng).
  const ref = dayStr(day), vaiMa = Object.fromEntries(S.data.mon_an.map((m) => [m.ma_mon, vaiOf(m)]));
  return Object.entries(readHistory()).some(([date, list]) =>
    date < ref && (new Date(ref) - new Date(date)) / 86400000 < soNgay && list.some((ma) => vaiMa[ma] === vai));
}
const duocMotNoi = (day, vai) => !ganDay(day, vai, LAU_CACH_NGAY) && !MOT_NOI.some((v) => v !== vai && ganDay(day, v, MOT_NOI_CACH_NGAY));
const tenMotNoi = (meals) => meals.toi.some((d) => vaiOf(d) === "nuong") ? "nướng" : "lẩu";

// ---------- Ghép bữa ----------
// Quy tắc:
//  - Lẩu chỉ ăn buổi tối (tối đa 1 lần/7 ngày). Hôm tối ăn lẩu thì trưa gợi ý món dễ nấu.
//  - Trưa: mặn + rau + canh. Món mặn kho/hầm/om/rim thì nấu dư, tối ăn lại -> tối chỉ nấu thêm rau + canh.
//  - Không lặp nguyên liệu chính trong ngày (rau thơm, gia vị dùng chung được); đạm tối khác đạm trưa.
//  - Trong một bữa: tối đa 1 món nấu lâu (kho/om/hầm/rim...) và 1 món cầu kì (nướng, nhồi, cuốn, chả...);
//    không 2 món cùng chiên/xào/nướng; canh có đạm thì khác nhóm đạm của món mặn.
//  - Món mặn có nhiều nước (om, bung, nấu, hầm, cà ri...) vẫn đủ 3 món, canh đi kèm là canh nhẹ (rau, trứng, đậu).
//  - Cả ngày tối đa 1 món nhiều dầu mỡ.
//  - Đủ đạm: điểm đạm cả bữa ≥ 2 (món mặn thịt/cá/hải sản 2, đạm nhẹ như trứng, đậu, cua đồng, đồ khô 1;
//    canh hoặc rau có thịt/cá/tôm 1, có trứng/đậu 0,5; canh cua đồng, canh rau 0).
//  - Trưa món mặn đạm nhẹ thì tối phải có món mặn thịt/cá (và không nấu dư món đạm nhẹ cho tối).
//  - Không 2 món rau lá trong một bữa (canh rau lá thì rau là củ quả, và ngược lại).
//  - Canh cua đồng ăn kèm cà pháo muối.
//  - Ưu tiên (bỏ được khi hết món): bữa có rau xanh; món mặn khó ăn với trẻ (cay, nhiều xương) thì canh có đạm dễ ăn.
const VAI_TU_LOAI = { canh: "canh", lau: "lau", nuong: "nuong", goi: "rau", trang_mieng: "trang_mieng", do_uong: "do_uong", an_vat: "an_vat", mon_chinh: "man" };
// Món mặn có nhiều nước mà nguyên liệu chính không có thịt/cá (cà tím bung đậu, ...) ăn như canh: xếp vào vai canh.
const vaiOf = (d) => {
  const v = S.nhan[d.ma_mon]?.vai_mam || VAI_TU_LOAI[d.loai] || "man";
  return v === "man" && NUOC_TEN.test(d.ten_mon) && damNL(d) === 1 ? "canh" : v;
};
const NUOC_TEN = /(^|\s)(om|bung|nấu|hầm|sốt vang|cà ri)(\s|$)|bò kho|riêu/i;
// Mức đạm theo nguyên liệu chính của món: 2 có thịt/cá/hải sản, 1 chỉ có đạm nhẹ (trứng, đậu phụ, cua đồng, đồ khô),
// 0 không có; null khi món chưa có bảng nguyên liệu.
const NHOM_DAM = new Set(["thịt", "hải sản", "thủy sản"]);
const NL_DAM_NHE = new Set(["cua_dong", "ca_com_kho", "ruoc_tuoi", "trung", "dau_phu", "xuong_heo", "tom_kho"]);
const NL_KHONG_DAM = new Set(["rong_sun", "rong_nho", "sua", "mo_heo"]);
const _damNL = {};
function damNL(d) {
  if (d.ma_mon in _damNL) return _damNL[d.ma_mon];
  const rows = (S.ingByDish[d.ma_mon] || []).filter((r) => r.vai_tro === "chinh");
  let m = rows.length ? 0 : null, chuaMa = false;
  for (const r of rows) for (const c of String(r.ma_nguyen_lieu || "").split("|")) {
    if (!S.ing[c]) chuaMa = true; // nguyên liệu chưa có mã (cá hồi, cá diêu hồng...): không đoán được từ bảng
    else if (NL_DAM_NHE.has(c)) m = Math.max(m, 1);
    else if (NHOM_DAM.has(S.ing[c].nhom) && !NL_KHONG_DAM.has(c)) m = 2;
  }
  return (_damNL[d.ma_mon] = m === 2 || !chuaMa ? m : null);
}
const hopTre = (d) => S.nhan[d.ma_mon]?.hop_tre_em !== "can_nhac";
const cachNau = (d) => S.nhan[d.ma_mon]?.cach_nau || "";
const damOf = (d) => { const n = S.nhan[d.ma_mon]?.nhom_dam; return n && n !== "khac" ? n : ""; };
// Món dễ nấu (cho bữa trưa hôm tối ăn lẩu): không hầm, không nướng, không khó, không quá 60 phút (nếu biết).
const deNau = (d) => !(Number(d.thoi_gian_phut) > 60) && d.do_kho !== "kho" &&
  cachNau(d) !== "nuong" && !/hầm/i.test(d.ten_mon) && !cauKi(d);
// Nấu lâu: để lửa nhỏ lâu nhưng ít công (thịt kho tàu, bò hầm). Món mặn loại này trưa nấu dư cho tối.
const nauLau = (d) => /(^|\s)(kho|hầm|om|rim|ram|bung|sốt vang)(\s|$)/i.test(d.ten_mon);
const khoHam = (d) => vaiOf(d) === "man" && nauLau(d);
// Cầu kì: nhiều công đoạn hoặc sơ chế lâu – nướng, nhồi, cuốn, viên, chả, gỏi nhiều thứ, món khó.
const cauKi = (d) => cachNau(d) === "nuong" || d.do_kho === "kho" || (cachNau(d) === "tron_cuon" && d.do_kho === "vua") ||
  /nướng|nhồi|cuốn|cuộn|(^|\s)(nem|chả|viên|mọc)(\s|$)|chả giò|hoành thánh|tẩm bột/i.test(d.ten_mon);
// Món mặn có nhiều nước (om, bung, nấu, hầm, cà ri, bò kho, sốt vang): bữa vẫn có canh nhưng là canh nhẹ (rau, trứng, đậu).
const coNuoc = (d) => vaiOf(d) === "man" && NUOC_TEN.test(d.ten_mon);
const CACH_KHONG_LAP = new Set(["chien", "xao", "nuong"]);
// Đạm nhẹ: trứng, đậu, cua đồng (chủ yếu lọc lấy nước), đồ khô ăn ít (cá khô, mực khô, ruốc, mắm).
// Điểm đạm: tính theo nguyên liệu chính; món chưa có bảng nguyên liệu thì theo nhóm đạm đã gắn nhãn.
// Thịt chỉ là nguyên liệu phụ (cà bung có ít thịt ba chỉ) tính như đạm nhẹ. Đồ khô, ruốc, mắm tối đa là đạm nhẹ.
function damMuc(d) {
  const dm = S.nhan[d.ma_mon]?.nhom_dam || "", nl = damNL(d);
  let m = nl === null ? (!dm || dm === "khac" ? 0 : dm === "trung_dau" ? 1 : 2) : nl || (dm && dm !== "khac" ? 1 : 0);
  if (m === 2 && /(^|\s)khô|ruốc/i.test(d.ten_mon)) m = 1;
  return m;
}
const damNhe = (d) => damMuc(d) < 2;
function damDiem(d) {
  const v = vaiOf(d), m = damMuc(d);
  if (v === "man" || v === "mot_to") return m; // món một tô (phở gà trưa) là cả bữa
  if (v === "canh" || v === "rau") {
    if (m === 2) return 1;
    if (m === 1) return String(d.nguyen_lieu_chinh || "").split("|").includes("cua_dong") ? 0 : 0.5; // canh cua đồng: chủ yếu nước
    return 0;
  }
  return 0;
}
const DAM_DU = 2;
const damBua = (bua) => bua.reduce((s, d) => s + damDiem(d), 0);
// Bữa đã đủ vai – lúc này mới xét đủ đạm.
const duVai = (bua) => ["man", "rau", "canh"].every((v) => bua.some((d) => vaiOf(d) === v));
// Canh nhẹ (đi với món mặn nhiều nước): canh rau, trứng, đậu, cua đồng – không có thịt/cá/tôm (xét cả nhãn nhóm đạm).
const canhNhe = (d) => damDiem(d) <= 0.5 &&
  (!damOf(d) || damOf(d) === "trung_dau" || String(d.nguyen_lieu_chinh || "").split("|").includes("cua_dong"));
const RAU_LA = new Set(["rau_muong", "mong_toi", "rau_day", "rau_ngot", "cai_xanh", "cai_thao", "bap_cai", "rau_bi", "rau_den",
  "rau_lang", "rau_ma", "xa_lach", "sau_dau", "rau_cai"]);
function rauLa(d) {
  const t = d.ten_mon.toLowerCase();
  return String(d.nguyen_lieu_chinh || "").split("|").some((c) => RAU_LA.has(c)) ||
    NL_TEN.some(([re, key]) => RAU_LA.has(key) && re.test(t));
}
// Món x có hợp với các món đã có trong bữa không (bua gồm cả món ăn lại từ trưa).
// Canh và món mặn không cùng loại đạm; hải sản tách theo con (tôm, mực, cua, nghêu/sò, hàu…): tôm hấp đi với canh hàu được.
const HAI_SAN = ["tom", "muc", "cua", "so_oc", "hau", "sua", "bach_tuoc"];
const damCanh = (d) => { const n = damOf(d); return n === "hai_san" ? "hs_" + (HAI_SAN.find((k) => nlChinh(d).has(k)) || "") : n; };
function hopBua(x, bua, ctx) {
  if (vaiOf(x) === "canh" && !canhNhe(x) && bua.some(coNuoc)) return false;
  if (coNuoc(x) && bua.some((d) => vaiOf(d) === "canh" && !canhNhe(d))) return false;
  if (nauLau(x) && bua.some(nauLau)) return false;
  if (cauKi(x) && bua.some(cauKi)) return false;
  if (CACH_KHONG_LAP.has(cachNau(x)) && bua.some((d) => cachNau(d) === cachNau(x))) return false;
  const dam = damCanh(x), canhVsMan = (d) => (vaiOf(x) === "canh") !== (vaiOf(d) === "canh");
  if (dam && bua.some((d) => canhVsMan(d) && damCanh(d) === dam)) return false;
  if (x.dau_mo === "nhieu" && ctx.mo >= 1) return false;
  if (laNuong(x) && ctx.nuong) return false; // cả ngày tối đa một món nướng
  const vx = vaiOf(x);
  if ((vx === "rau" || vx === "canh") && rauLa(x) && bua.some((d) => ["rau", "canh"].includes(vaiOf(d)) && rauLa(d))) return false;
  if (vx === "man" && ctx.damChinh && damDiem(x) < 2) return false;
  if (["man", "rau", "canh"].includes(vx) && duVai([...bua, x]) && damBua([...bua, x]) < DAM_DU) return false;
  return true;
}
const RAU_XANH = new Set(["rau_muong", "mong_toi", "rau_day", "rau_ngot", "cai_xanh", "cai_thao", "bap_cai", "rau_bi", "rau_den",
  "rau_lang", "rau_ma", "sup_lo", "mang_tay", "dau_co_ve", "kho_qua", "su_hao", "gia", "su_su"]);
const coRauXanh = (d) => [...nlChinh(d, true)].some((k) => RAU_XANH.has(k));
// Ưu tiên mềm: rau xanh; món mặn không hợp trẻ thì canh có đạm dễ ăn (trứng, đậu, thịt heo, gà) và hợp trẻ.
function uaThich(x, bua, vai) {
  if (vai === "rau" && !coRauXanh(x)) return false;
  if (vai === "canh" && !bua.some(coRauXanh) && !coRauXanh(x)) return false;
  const man = bua.find((d) => vaiOf(d) === "man");
  if (vai === "canh" && man && !hopTre(man) && !(hopTre(x) && ["trung_dau", "heo", "ga"].includes(damOf(x)))) return false;
  return true;
}
// Chọn lần lượt các vai cho một bữa; điều kiện nới dần khi không còn món thỏa.
// ex.da_xem: món đã hiện (khi bấm Đổi) – chỉ dùng lại khi món chưa xem không thỏa quy tắc;
// ex.cam: món đã có trong ngày hoặc vừa hiện – không bao giờ chọn.
function pickBua(ranked, vais, ex, used, ctx, bua = [], them = {}) {
  // Món đầu (thường là món mặn) quyết định các món sau: nếu bữa phải nới quy tắc thì thử lại với món đầu khác.
  let best = null;
  const boQua = new Set();
  for (let lan = 0; lan < 4; lan++) {
    const u = new Set(used), c = { ...ctx, tlDung: new Set(ctx.tlDung || []) }, b = [...bua];
    const r = ghepBua(ranked, vais, { da_xem: ex.da_xem, cam: [...ex.cam, ...boQua] }, u, c, b, them);
    if (!best || r.no < best.no) best = { ...r, u, c, b };
    if (!r.no || !r.out[0]) break;
    boQua.add(r.out[0].ma_mon);
  }
  best.u.forEach((k) => used.add(k));
  Object.assign(ctx, best.c);
  bua.splice(0, bua.length, ...best.b);
  return best.out;
}
const dungDoSom = (d) => d.reasons?.some((r) => r.text === "Đồ trong tủ cần dùng sớm");
// Đồ trong tủ của món (mã đang ghi trong tủ); món dùng đồ sắp hết hạn mà trong ngày (và hôm nay, nếu đang xếp ngày mai)
// chưa có món nào dùng tới – mỗi thứ chỉ cần dùng một lần, món sau ưu tiên thứ khác.
const doTuCua = (d) => chinhCua(d).map(trongTu).filter(Boolean);
const dungDoSomMoi = (d, ctx) => dungDoSom(d) && doTuCua(d).some((c) => canDungSom(c) && !ctx.tlDung?.has(c));
// Đồ tươi (ngăn mát) còn trong tủ chưa món nào dùng tới – ưu tiên sau đồ sắp hết hạn, trước món phải đi chợ.
const TU_TUOI_NGAY = 7;
const dungDoTuoiMoi = (d, ctx) => doTuCua(d).some((c) => { const h = hanTL(c); return h && !h.da && h.con >= 0 && h.con <= TU_TUOI_NGAY && !ctx.tlDung?.has(c); });
// no: số món phải nới quy tắc (bỏ điều kiện riêng của vai, trùng nguyên liệu hoặc phạm quy tắc bữa).
function ghepBua(ranked, vais, ex, used, ctx, bua, them) {
  const cam = new Set(ex.cam), out = [];
  let no = 0;
  for (const vai of vais) {
    const t = them[vai] || (() => true), cung = (x) => khongTrung(x, used) && hopBua(x, bua, ctx);
    const pool2 = ranked.filter((d) => d.score > -3 && vaiOf(d) === vai && !cam.has(d.ma_mon));
    // Món dùng đồ trong tủ cần dùng sớm (hải sản tươi, rau…) được ưu tiên trước, và gợi ý lại dù đã xem
    // (trừ khi vừa hiện trong ~4 lần Đổi gần nhất) để không bỏ phí đồ.
    const gan = new Set([...ex.da_xem].slice(-16));
    const pool1 = pool2.filter((d) => !ex.da_xem.has(d.ma_mon) || (dungDoSomMoi(d, ctx) && !gan.has(d.ma_mon)));
    // Hết món chưa xem: lấy lại món xem đã lâu nhất trước (xoay vòng hết lượt), không chỉ mấy món điểm cao nhất.
    const thuTu = [...ex.da_xem], xemLau = (d) => (thuTu.indexOf(d.ma_mon) + 1) || 0;
    pool2.sort((a, b) => xemLau(a) - xemLau(b));
    // Đồ trong tủ được ưu tiên kể cả rau không phải rau xanh (bí đao luộc…): canh sau đó vẫn ưu tiên có rau xanh (uaThich).
    const tuOk = (x) => cung(x) && t(x);
    const muc = [(x) => dungDoSomMoi(x, ctx) && tuOk(x), (x) => dungDoTuoiMoi(x, ctx) && tuOk(x), (x) => cung(x) && t(x) && uaThich(x, bua, vai), (x) => cung(x) && t(x), cung, (x) => khongTrung(x, used), () => true];
    let d = null;
    for (let i = 0; i < muc.length && !d; i++) {
      // Mức đồ trong tủ (0, 1): món chưa xem trước, rồi xoay vòng cả món đã xem (xem lâu nhất trước) – bấm Đổi vẫn ra món
      // dùng đồ trong tủ (rau muống, mồng tơi…) trước món phải đi chợ.
      const c = pool1.filter(muc[i]).concat(pool2.filter((x) => !pool1.includes(x) && muc[i](x)));
      const tre = ctx.trua ? () => true : hopTre; // trưa chỉ 2 người lớn: không cần ưu tiên món hợp trẻ em
      if (c.length) { d = c.find((x) => tre(x) && pool1.includes(x)) || c.find(tre) || c[0]; if (i >= 4) no += i - 3; }
    }
    if (!d) continue;
    out.push(d); bua.push(d); cam.add(d.ma_mon); dungNL(d, used);
    if (d.dau_mo === "nhieu") ctx.mo++;
    if (laNuong(d)) ctx.nuong = true;
    doTuCua(d).forEach((c) => ctx.tlDung?.add(c));
  }
  return { out, no };
}
// Món vừa hiện ở lần trước (3 món cuối trong danh sách đã xem) để bấm Đổi luôn ra bữa khác.
const vuaHien = (daXem) => [...daXem].slice(-3);

// Nguyên liệu chính của món: lấy từ bảng định lượng, món chưa có thì đoán theo tên.
const NL_TEN = [
  [/tôm|hải sản/, "tom"], [/mực|hải sản/, "muc"], [/cua|ghẹ/, "cua"], [/nghêu|ngao|sò|ốc|hến/, "so_oc"], [/sứa/, "sua"],
  [/(^|\s)cá(\s|$)|chả cá/, "ca"], [/ếch/, "ech"], [/(^|\s)dê(\s|$)/, "de"], [/cừu/, "cuu"], [/(^|\s)(bò|bê)(\s|$)/, "bo"],
  [/(^|\s)(gà|vịt|ngan)(\s|$)/, "ga"], [/(?<!cá )trứng/, "trung"], [/đậu (phụ|hũ)|tàu hũ/, "dau_phu"],
  [/thịt(?! (bò|gà|vịt|dê|cừu|ếch))|sườn|ba chỉ|ba rọi|(^|\s)giò(\s|$)|(^|\s)heo|lợn|nem|chả lá lốt|chả giò/, "heo"],
  [/khoai tây/, "khoai_tay"], [/cà rốt/, "ca_rot"], [/bí đỏ|bí ngô/, "bi_do"], [/bí đao|bí xanh/, "bi_dao"], [/(^|\s)bầu/, "bau"],
  [/mướp/, "muop"], [/cà tím|cà bung/, "ca_tim"], [/cà chua|sốt cà/, "ca_chua"], [/su su|đọt su/, "su_su"], [/su hào/, "su_hao"],
  [/củ cải/, "cu_cai"], [/bắp cải/, "bap_cai"], [/đậu que|đậu cô ve/, "dau_co_ve"], [/đậu bắp/, "dau_bap"], [/ngô|(?<!đậu )bắp(?! (cải|bò))/, "ngo"],
  [/nấm/, "nam"], [/xoài/, "xoai_uc"], [/măng tây/, "mang_tay"], [/rau muống/, "rau_muong"], [/mồng tơi/, "mong_toi"],
  [/rau ngót/, "rau_ngot"], [/khổ qua|mướp đắng/, "kho_qua"], [/khoai sọ|khoai môn/, "khoai_mon"], [/khoai lang|rau lang/, "khoai_lang"],
  [/khoai mỡ/, "khoai_mo"], [/rong biển/, "rong_bien"], [/(^|\s)giá(\s|$)/, "gia"], [/cải thảo/, "cai_thao"], [/súp lơ|bông cải/, "sup_lo"],
  [/đậu hà lan/, "dau_ha_lan"], [/rau dền/, "rau_den"], [/cải (ngọt|chíp|bẹ|xanh|cúc|ngồng)/, "cai_xanh"], [/dưa (leo|chuột)/, "dua_leo"],
  [/đu đủ/, "du_du"], [/bưởi/, "buoi"], [/chuối xanh/, "chuoi_xanh"], [/lươn/, "luon"], [/(^|\s)ốc(\s|$)/, "so_oc"],
  [/hoa chuối/, "hoa_chuoi"], [/dứa|(^|\s)thơm(\s|$)/, "thom"], [/lòng (heo|lợn)|lưỡi heo/, "heo"],
];
const NL_MA = { thit_heo: "heo", long_heo: "heo", ba_chi: "heo", suon_heo: "heo", chan_gio: "heo", xuong_heo: "heo", thit_bam: "heo",
  nac_vai: "heo", thit_nac: "heo", ga_nguyen_con: "ga", canh_ga: "ga", uc_ga: "ga", chan_co_ga: "ga", long_ga: "ga", ba_chi_bo_my: "bo", mo_heo: "heo", tai_heo: "heo", luoi_heo: "heo", da_heo: "heo", vit: "ga", ngan: "ga", chim_cut: "ga", tom_the: "tom", tom_hum: "tom", muc_tuoi: "muc", muc_mot_nang: "muc",
  thit_bo: "bo", ga_ta: "ga", thit_de: "de", thit_cuu: "cuu", cua_dong: "cua", sup_lo_trang: "sup_lo", bo_booth: "bo_trai", bo_sap: "bo_trai",
  ghe: "cua", cua_bien: "cua", ngheu: "so_oc", oc: "so_oc", oc_dong: "so_oc", so_diep: "so_oc", gia_do: "gia" };
const NL_CHUNG = new Set(["rau_thom", "hanh_la", "sa_ot", "sa", "gung", "ot", "hanh_tay", "toi_pr", "hanh_tim", "mam_ca_na", "muoi_ca_na", "khe_me", "dau_phong", "bun", "banh_trang", "bot_gao", "xa_lach"]);
// Không trùng nguyên liệu giữa các món trong ngày chỉ xét nguyên liệu chính (theo tên món và dòng "chinh"):
// cà chua, dứa… nấu kèm (vai "phu") không chặn món khác. tatCa: kể cả nguyên liệu phụ (để biết món có rau xanh không).
const _keys = {}, _keysAll = {};
function nlChinh(d, tatCa = false) {
  const kho = tatCa ? _keysAll : _keys;
  if (kho[d.ma_mon]) return kho[d.ma_mon];
  const k = new Set(), t = d.ten_mon.toLowerCase();
  for (const [re, key] of NL_TEN) if (re.test(t)) k.add(key);
  for (const r of S.ingByDish[d.ma_mon] || []) {
    if (r.vai_tro === "gia_vi" || (!tatCa && r.vai_tro === "phu")) continue;
    if (motNoi(d) && r.vai_tro !== "chinh") continue; // lẩu, nướng: rau, bún đi kèm không tính là nguyên liệu chính
    for (const c of String(r.ma_nguyen_lieu || "").split("|").filter(Boolean))
      if (!NL_CHUNG.has(c)) k.add(NL_MA[c] || (c.startsWith("ca_") && !["ca_rot", "ca_chua", "ca_tim", "ca_phao"].includes(c) ? "ca" : c));
  }
  return (kho[d.ma_mon] = k);
}
const khongTrung = (d, used) => ![...nlChinh(d)].some((k) => used.has(k));
const dungNL = (d, used) => nlChinh(d).forEach((k) => used.add(k));

// Món điểm cao nhất theo vai; thử lần lượt các điều kiện từ chặt đến lỏng, ưu tiên món hợp trẻ em.
function pickRole(ranked, vai, exclude, ...conds) {
  const pool = ranked.filter((d) => d.score > -3 && vaiOf(d) === vai && !exclude.has(d.ma_mon));
  for (const ok of [...conds, () => true]) {
    const c = pool.filter(ok);
    if (c.length) return c.find(hopTre) || c[0];
  }
  return null;
}

// giu: món đã chọn của bữa – giữ nguyên; chỉ gợi ý các vai còn thiếu, phải hợp quy tắc với món đã chọn.
const VAI_BUA = ["man", "rau", "canh"];
// Món nhiều nước ăn với bún thay cơm (như lẩu nhưng thiếu rau): bữa đó chỉ thêm 1 món rau, không canh; nấu một nồi ăn cả ngày.
const AN_BUN = new Set(["ech_om_chuoi_dau"]);
const anBun = (d) => AN_BUN.has(d?.ma_mon);
const conThieu = (giu) => giu.some(anBun) ? (giu.some((d) => vaiOf(d) === "rau") ? [] : ["rau"]) : VAI_BUA.filter((v) => !giu.some((d) => vaiOf(d) === v));
const THU_TU_VAI = ["lau", "nuong", "man", "rau", "canh", "mot_to", "dua_kem", "trang_mieng"];
// Canh cua đồng ăn kèm cà pháo muối cho giòn miệng (nếu bữa chưa có đồ ăn kèm).
const MA_CA_PHAO = "ca_phao_muoi_xoi", MA_DUA_GOP = "dua_gop_su_hao", MA_DO_CHUA = "do_chua_ca_rot_cu_cai";
function themKem(ranked, bua, cam, used = new Set(), day = 0) {
  if (bua.some((d) => vaiOf(d) === "dua_kem")) return bua;
  const canhCua = bua.some((d) => vaiOf(d) === "canh" && String(d.nguyen_lieu_chinh || "").split("|").includes("cua_dong"));
  // Đồ ăn kèm làm trong ngày (dưa cải muối chua phải ủ nhiều ngày nên không gợi ý): canh cua – cà pháo;
  // món nướng – đồ chua; thịt, cá kho/chiên – dưa góp cho đỡ ngán.
  const man = bua.filter((d) => vaiOf(d) === "man");
  const ds = canhCua ? [MA_CA_PHAO]
    : man.some((d) => cachNau(d) === "nuong") ? [MA_DO_CHUA, MA_DUA_GOP]
    : man.some((d) => ["kho_om", "chien"].includes(cachNau(d)) && ["heo", "ca"].includes(damOf(d))) ? [MA_DUA_GOP, MA_DO_CHUA] : [];
  // Vừa ăn gần đây (điểm thấp) thì thôi; không trùng nguyên liệu trong ngày (dưa góp, đồ chua có cà rốt, củ cải).
  const k = ds.map((ma) => ranked.find((d) => d.ma_mon === ma)).find((d) => d && d.score > -3 && !cam.includes(d.ma_mon) && khongTrung(d, used) &&
    daysSinceSuggested(d.ma_mon, dayStr(day)) > 3); // mỗi món ăn kèm cách nhau ít nhất 4 ngày
  if (k) dungNL(k, used);
  return k ? [...bua, k] : bua;
}
const theoVai = (list) => [...list].sort((a, b) => THU_TU_VAI.indexOf(vaiOf(a)) - THU_TU_VAI.indexOf(vaiOf(b)));

function pickTrua(ranked, daXem, cam, used, ctx, deThoi, giu = []) {
  const de = deThoi ? { man: deNau, rau: deNau, canh: deNau } : {};
  const ex = { da_xem: daXem, cam: [...cam, ...giu.map((d) => d.ma_mon), ...vuaHien(daXem)] };
  ctx.trua = true;
  const bua = [...giu, ...pickBua(ranked, conThieu(giu), ex, used, ctx, [...giu], de)];
  ctx.trua = false;
  // Món mặn vừa ghép là món ăn với bún: bỏ canh đã ghép, thay bằng rau nếu chưa có.
  if (!giu.some(anBun) && bua.some(anBun)) {
    const giuLai = bua.filter((d) => vaiOf(d) !== "canh" || giu.includes(d));
    return theoVai(giuLai);
  }
  return theoVai(themKem(ranked, bua, ex.cam, used, ctx.day));
}

// Số người ăn: trưa 2 người lớn, tối thêm 2 bé đi học về. Tối cơm đủ 4 món (thêm một món mặn hợp bé).
const SO_NGUOI = { trua: 2, toi: 4 };
const MON_TOI = 4;
const monChinhBua = (bua) => bua.filter((d) => !["dua_kem", "trang_mieng", "do_uong"].includes(vaiOf(d)));
function themManToi(ranked, bua, ex, used, ctx, trua = []) {
  if (bua.some(motNoi) || bua.some(anBun) || monChinhBua(bua).length >= MON_TOI) return bua;
  const damCo = new Set([...bua, ...trua].filter((d) => vaiOf(d) === "man").map(damOf)); // khác đạm cả bữa trưa
  const them = pickBua(ranked, ["man"], { ...ex, cam: [...ex.cam, ...bua.map((d) => d.ma_mon)] }, used, ctx, [...bua],
    { man: (x) => hopTre(x) && !damCo.has(damOf(x)) && !coNuoc(x) });
  return [...bua, ...them];
}
function pickToi(ranked, daXem, used, ctx, trua, du, giu = []) {
  const coSan = [...du, ...giu.filter((d) => !du.some((x) => x.ma_mon === d.ma_mon))];
  const ex = { da_xem: daXem, cam: [...trua.map((d) => d.ma_mon), ...giu.map((d) => d.ma_mon), ...vuaHien(daXem)] };
  const damTrua = damOf(trua.find((d) => vaiOf(d) === "man") || {});
  const bua = [...coSan, ...pickBua(ranked, conThieu(coSan), ex, used, ctx, [...coSan], { man: (x) => !damTrua || damOf(x) !== damTrua })];
  return theoVai(themKem(ranked, themManToi(ranked, bua, ex, used, ctx, trua), ex.cam, used, ctx.day));
}

// Phở trưa nấu dư nước dùng, tối nấu súp/miến thay canh. Phở được chọn khi điểm không kém món mặn tốt nhất quá 2 điểm,
// cách lần trước hơn 7 ngày; trưa đã chọn phở thì giữ.
const NUOC_DUNG_DU = { pho_ga: ["mien_ga", "sup_ga_ngo_nam", "sup_ga_ngo_ngot"] };
const PHO_CACH_NGAY = 7;
function phoTrua(ranked, day, kTrua, kToi, sh) {
  const giu = kTrua.find((d) => NUOC_DUNG_DU[d.ma_mon]);
  if (giu || kTrua.length || kToi.some(anBun)) return giu || null;
  const bestMan = ranked.find((d) => d.score > -3 && vaiOf(d) === "man");
  return ranked.find((d) => NUOC_DUNG_DU[d.ma_mon] && !sh.trua.has(d.ma_mon) && d.score >= (bestMan?.score ?? -99) - 2 &&
    daysSinceSuggested(d.ma_mon, dayStr(day)) > PHO_CACH_NGAY && !kToi.some((x) => damOf(x) && damOf(x) === damOf(d) && vaiOf(x) === "man")) || null;
}
// Trưa một tô khác phở (bún, miến, cháo, mì, bánh canh): thỉnh thoảng – điểm không kém món mặn tốt nhất quá 1 điểm
// và 3 ngày qua chưa có món một tô; tối vẫn cơm đủ món, không nấu dư. Chủ nhà chọn món một tô cho trưa thì giữ.
const TO_TRUA = /^(bún|miến|phở|cháo|mì|bánh canh|hủ tiếu)/i, MOT_TO_CACH_NGAY = 3;
const laToTrua = (d) => vaiOf(d) === "mot_to" && TO_TRUA.test(d.ten_mon) && !NUOC_DUNG_DU[d.ma_mon];
function toTrua(ranked, day, kTrua, kToi, sh) {
  const giu = kTrua.find(laToTrua);
  if (giu || kTrua.length || kToi.some(anBun)) return giu || null;
  const ref = dayStr(day), mon = S.monMa ||= Object.fromEntries(S.data.mon_an.map((d) => [d.ma_mon, d]));
  const gan = Object.entries(readHistory()).some(([date, list]) => date < ref && (Date.parse(ref) - Date.parse(date)) / 864e5 <= MOT_TO_CACH_NGAY &&
    list.some((ma) => mon[ma] && vaiOf(mon[ma]) === "mot_to"));
  if (gan || [...sh.trua].some((ma) => mon[ma] && laToTrua(mon[ma]))) return null; // vừa Đổi khỏi một tô thì quay về bữa cơm
  const bestMan = ranked.find((d) => d.score > -3 && vaiOf(d) === "man");
  return ranked.find((d) => laToTrua(d) && d.score > -3 && !sh.trua.has(d.ma_mon) && d.score >= (bestMan?.score ?? -99) - 1 &&
    daysSinceSuggested(d.ma_mon, ref) > 10 &&
    !kToi.some((x) => damOf(x) && damOf(x) === damOf(d) && vaiOf(x) === "man")) || null;
}
// keep.trua / keep.toi: các món giữ nguyên (món đã chọn, hoặc cả bữa còn lại khi bấm Đổi một bữa).
// keep.bo.trua / .toi: món chủ nhà đã bỏ (nút ✕) trong ngày – không gợi ý lại (trừ khi đang giữ).
function pickMeals(ranked, day, keep = {}) {
  const bo = keep.bo || { trua: new Set(), toi: new Set() };
  const giu = new Set([...(keep.trua || []), ...(keep.toi || [])].map((d) => d.ma_mon));
  const loai = new Set([...bo.trua, ...bo.toi].filter((ma) => !giu.has(ma)));
  const r = pickMeals0(loai.size ? ranked.filter((d) => !loai.has(d.ma_mon)) : ranked, day, keep);
  // Chủ nhà bấm "nấu dư cho tối" ở món trưa (một hay nhiều món): tối ăn tiếp các món đó (bữa phở ghép riêng nên thêm vào đây).
  if (!r.lau) {
    for (const ma of keep.du || []) {
      const d = r.trua.find((x) => x.ma_mon === ma);
      if (d && !r.du.includes(ma)) { r.toi = theoVai([d, ...r.toi.filter((x) => x.ma_mon !== ma)]); r.du.push(ma); }
    }
    for (const d of r.toi) if (!r.du.includes(d.ma_mon) && r.trua.some((t) => t.ma_mon === d.ma_mon)) r.du.push(d.ma_mon); // có ở cả hai bữa: trưa nấu dư ăn tiếp tối
  }
  const boDu = r.du.filter((ma) => bo.toi.has(ma)); // đã bỏ phần ăn tiếp ở tối
  if (boDu.length) { r.toi = r.toi.filter((d) => !boDu.includes(d.ma_mon)); r.du = r.du.filter((ma) => !boDu.includes(ma)); }
  return r;
}
function pickMeals0(ranked, day, keep = {}) {
  const sh = S.shown[day], used = new Set();
  const kTrua = keep.trua || [], kToi = keep.toi || [];
  const ctx = { day, mo: [...kTrua, ...kToi].filter((d) => d.dau_mo === "nhieu").length, nuong: [...kTrua, ...kToi].some(laNuong),
    tlDung: new Set([...kTrua, ...kToi, ...(day && S.meals[0] ? mealDishes(S.meals[0]) : [])].flatMap(doTuCua)) };
  [...kTrua, ...kToi].forEach((d) => dungNL(d, used));
  // Bữa tối một món (lẩu, nướng): giữ nếu đã chọn; nếu tối chưa có món nào giữ thì xét gợi ý
  // (không trùng nguyên liệu bữa trưa, điểm không thua món mặn tốt nhất).
  let toi = kToi.some(motNoi) ? [...kToi] : null;
  const coDu = kTrua.some((d) => (keep.du || []).includes(d.ma_mon)); // trưa có món nấu dư: tối ăn tiếp, không gợi ý lẩu
  if (!toi && !kToi.length && !coDu && !kTrua.some((d) => NUOC_DUNG_DU[d.ma_mon] || anBun(d))) { // trưa nấu món ăn với bún thì tối ăn tiếp
    const bestMan = ranked.find((d) => d.score > -3 && vaiOf(d) === "man");
    const ung = MOT_NOI.filter((v) => duocMotNoi(day, v))
      .map((v) => pickRole(ranked, v, new Set([...sh.toi, ...kTrua.map((d) => d.ma_mon)]), (x) => khongTrung(x, used)))
      .filter((l) => l && khongTrung(l, used) && l.score >= (bestMan?.score ?? -99))
      .sort((a, b) => ranked.indexOf(a) - ranked.indexOf(b));
    if (ung.length) { toi = [ung[0]]; dungNL(ung[0], used); }
  }
  if (toi) {
    if (toi.some(laNuong)) ctx.nuong = true;
    if (!toi.some((d) => vaiOf(d) === "trang_mieng")) {
      const tm = pickRole(ranked, "trang_mieng", new Set([...sh.toi, ...kTrua.map((d) => d.ma_mon)]), (x) => khongTrung(x, used) && !(cauKi(x) && toi.some(cauKi)));
      if (tm) { toi.push(tm); dungNL(tm, used); }
    }
    const trua = pickTrua(ranked, sh.trua, toi.map((d) => d.ma_mon), used, ctx, true, kTrua);
    return { trua, toi: theoVai(toi), lau: true, du: [] };
  }
  const pho = phoTrua(ranked, day, kTrua, kToi, sh);
  const to = !pho && toTrua(ranked, day, kTrua, kToi, sh);
  if (to) {
    dungNL(to, used);
    ctx.damChinh = true; // trưa một tô nhẹ: tối phải có thịt/cá
    const trua = theoVai([to, ...kTrua.filter((d) => d.ma_mon !== to.ma_mon)]);
    return { trua, toi: pickToi(ranked, sh.toi, used, ctx, trua, [], kToi), lau: false, du: [] };
  }
  if (pho) {
    // Trưa phở (một tô), nấu dư nước dùng; tối cơm đủ món, súp/miến nấu từ nước dùng đó thay canh.
    dungNL(pho, used);
    const ds = NUOC_DUNG_DU[pho.ma_mon];
    const kem = kToi.find((d) => ds.includes(d.ma_mon)) || ranked.find((d) => ds.includes(d.ma_mon) && !sh.toi.has(d.ma_mon)) ||
      ranked.find((d) => ds.includes(d.ma_mon));
    const giu = [...new Set([kem, ...kToi])].filter(Boolean);
    ctx.damChinh = true;
    const ex = { da_xem: sh.toi, cam: [pho.ma_mon, ...giu.map((d) => d.ma_mon), ...vuaHien(sh.toi)] };
    const vais = ["man", "rau"].filter((v) => !giu.some((d) => vaiOf(d) === v));
    const toi = theoVai(themManToi(ranked, [...giu, ...pickBua(ranked, vais, ex, used, ctx, [...giu], { man: (x) => damOf(x) !== damOf(pho) })], ex, used, ctx));
    return { trua: theoVai([pho, ...kTrua.filter((d) => d.ma_mon !== pho.ma_mon)]), toi, lau: false, du: [], pho: pho.ma_mon, kem: kem?.ma_mon || null };
  }
  const trua = pickTrua(ranked, sh.trua, kToi.map((d) => d.ma_mon), used, ctx, false, kTrua);
  const manTrua = trua.find((d) => vaiOf(d) === "man");
  const duChon = trua.filter((d) => (keep.du || []).includes(d.ma_mon));
  const du = duChon.length ? duChon : manTrua && anBun(manTrua) && !keep.bo?.toi?.has(manTrua.ma_mon) ? [manTrua] : []; // nấu dư chỉ khi chủ nhà chọn (món ăn với bún thì nấu một nồi cả ngày)
  ctx.damChinh = !manTrua || damDiem(manTrua) < 2; // trưa đạm nhẹ: tối phải có thịt/cá
  const toiMoi = pickToi(ranked, sh.toi, used, ctx, trua, du, kToi);
  return { trua, toi: toiMoi, lau: false, du: du.map((d) => d.ma_mon) };
}
// Số người ăn món trong ngày: trưa 2, tối 4, món nấu dư trưa ăn tiếp tối 6; món một tô / ăn với bún nấu cả ngày tính theo bữa có món.
function soNguoiMon(m, ma) {
  if (!m) return 4;
  if (laDu(m, ma)) return SO_NGUOI.trua + SO_NGUOI.toi;
  return (m.trua.some((d) => d.ma_mon === ma) ? SO_NGUOI.trua : 0) + (m.toi.some((d) => d.ma_mon === ma) ? SO_NGUOI.toi : 0) || 4;
}
// Món phải nấu (món ăn lại từ trưa không tính 2 lần).
// Món trưa nấu dư cho tối (m.du: danh sách mã món).
const laDu = (m, ma) => !!m?.du?.includes(ma);
const mealDishes = (m) => [...m.trua, ...m.toi.filter((d) => !laDu(m, d.ma_mon))];

// ---------- Thời tiết ----------
function wmo(code) {
  if (code === 0) return ["☀️", "Trời quang, nắng"];
  if (code <= 2) return ["🌤️", "Ít mây"];
  if (code === 3) return ["☁️", "Nhiều mây"];
  if (code <= 48) return ["🌫️", "Sương mù"];
  if (code <= 57) return ["🌦️", "Mưa phùn"];
  if (code <= 67) return ["🌧️", "Mưa"];
  if (code <= 82) return ["🌧️", "Mưa rào"];
  return ["⛈️", "Dông"];
}


// Đồ tươi sống (thịt, hải sản) của các món ngày mai – thường để ngăn đá, cần rã đông từ tối nay.
const FROZEN_GROUPS = ["thịt", "hải sản"];
const NOT_FROZEN = ["rong_sun", "sua", "muc_mot_nang", "mo_heo", "thit_hop"]; // rong khô, sứa ngâm, mực phơi: không cần rã đông lâu
const FROZEN_WORDS = /chả cá|xương|sườn|giò heo/i;
const NAU_THANG = new Set(["tom_the", "tom_hum", "muc_tuoi"]); // tôm, mực: lấy từ ngăn đá nấu thẳng, không rã đông
const MO_HEO = /^mỡ/i; // mỡ heo (mỡ phần, mỡ nước) luôn để ngăn mát – không tính "thịt nửa nạc nửa mỡ"
// Rã đông theo tủ lạnh: "tu" – tủ đang ghi đồ: chỉ nhắc thứ đang ghi ❄ ngăn đá; "mua_mai" – tủ trống và hẹn đi chợ
// ngày mai: đồ cho bữa mai mua tươi, không nhắc; "chua_ro" – tủ trống: nhắc kèm "nếu có sẵn trong ngăn đá".
const cheDoRaDong = () => Object.keys(tuLanh()).some((c) => S.ing[c]) ? "tu" : dcCaiDat().tu === 1 ? "mua_mai" : "chua_ro";
const trongNganDa = (codes) => codes.some((c) => trongTu(c) && tuLanh()[trongTu(c)].da);
// thang: nhận tên các thứ nấu thẳng từ ngăn đá (tôm, mực) để nhắc riêng.
function thawList(meals, thang = [], cheDo = cheDoRaDong()) {
  const out = [];
  if (cheDo === "mua_mai") return out;
  for (const d of mealDishes(meals)) {
    const f = laDu(meals, d.ma_mon) ? 2 : 1; // nấu dư cho bữa tối
    for (const r of S.ingByDish[d.ma_mon] || []) {
      if (r.vai_tro === "gia_vi") continue;
      if (motNoi(d) && r.vai_tro !== "chinh") continue; // lẩu, nướng: rau, bún đi kèm không tính là nguyên liệu chính
      if (MO_HEO.test(r.ten_hien_thi)) continue;
      const codes = String(r.ma_nguyen_lieu || "").split("|").filter(Boolean);
      if (codes.length && codes.every((c) => NAU_THANG.has(c))) {
        if ((cheDo !== "tu" || trongNganDa(codes)) && !thang.includes(r.ten_hien_thi)) thang.push(r.ten_hien_thi);
        continue;
      }
      const frozen = codes.length
        ? codes.some((c) => FROZEN_GROUPS.includes(S.ing[c]?.nhom) && !NOT_FROZEN.includes(c))
        : FROZEN_WORDS.test(r.ten_hien_thi);
      if (frozen && cheDo === "tu" && !trongNganDa(codes)) continue; // tủ không ghi thứ này ở ngăn đá (không có, hoặc ở ngăn mát)
      if (frozen) out.push({ ten: r.ten_hien_thi, mon: d.ten_mon + (f > 1 ? " (gồm phần cho bữa tối)" : ""), qty: scaleQty(r, f) });
    }
  }
  return out;
}


// Số lượng theo khẩu phần: "theo_nguoi" nhân thẳng, "theo_noi" tăng chậm hơn (60%).
function scaleQty(row, factor) {
  const q = Number(row.so_luong);
  if (!row.so_luong && row.so_luong !== 0 || isNaN(q)) return row.don_vi || "";
  const f = row.kieu_tinh === "theo_noi" ? 1 + (factor - 1) * 0.6 : factor;
  let v = q * f;
  const unit = row.don_vi;
  if (["g", "ml"].includes(unit)) v = v >= 100 ? Math.round(v / 10) * 10 : Math.round(v);
  else v = Math.max(0.5, Math.round(v * 2) / 2);
  if (unit === "g" && v >= 1000) return `${fmt(v / 1000)} kg`;
  if (unit === "ml" && v >= 1000) return `${fmt(v / 1000)} lít`;
  return `${fmt(v)} ${unit}`;
}
const fmt = (v) => (Math.round(v * 100) / 100).toLocaleString("vi-VN");


// ---------- Giao diện chung ----------
const THU = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
function ngayVN(i = 0) {
  const [y, m, d] = dayStr(i).split("-").map(Number);
  return `${THU[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${d}/${m}`;
}

// Thanh trên: ngày + thời tiết gói trong một nhãn.
function headerBar() {
  document.getElementById("today").textContent = ngayVN(0);
  const d = S.weather?.daily, c = S.weather?.current, wx = document.getElementById("wx");
  if (!d) { wx.hidden = true; return; }
  const [icon] = wmo(c ? c.weather_code : d.weather_code[0]);
  wx.textContent = `${icon} ${Math.round(c ? c.temperature_2m : d.temperature_2m_max[0])}°${d.precipitation_probability_max[0] != null ? ` · mưa ${d.precipitation_probability_max[0]}%` : ""}`;
}

// Lời khuyên theo thời tiết: so tổng điểm các quy tắc nghiêng về món nóng với món mát, kèm lý do chính.
function loiKhuyen(day) {
  const d = S.weather.daily, hits = weatherRulesHit(day);
  const theo = (h) => hits.filter((r) => r.ap_dung_cho === `nhiet=${h}` && Number(r.diem) > 0);
  const tong = (h) => theo(h).reduce((t, r) => t + Number(r.diem), 0);
  if (!tong("nong") && !tong("mat")) return null;
  const huong = tong("nong") >= tong("mat") ? "nong" : "mat";
  const r = theo(huong).sort((a, b) => b.diem - a.diem)[0];
  const lyDo = {
    precipitation_sum: `dự báo mưa ${d.precipitation_sum[day]} mm`,
    precipitation_probability_max: `khả năng mưa ${d.precipitation_probability_max[day]}%`,
    temperature_2m_max: `${r.ten.toLowerCase()}, cao nhất ${Math.round(d.temperature_2m_max[day])}°`,
    uv_index_max: `UV ${Math.round(d.uv_index_max[day])}`,
  }[r.bien] || r.ten.toLowerCase();
  return { huong, text: huong === "nong" ? "Ưu tiên món nóng, ấm bụng" : "Ưu tiên món mát, ít dầu", lyDo };
}

// Dự báo trong ngày (khớp với lời khuyên) + lời khuyên; chạm để xem chi tiết.
function weatherTip(day) {
  const d = S.weather?.daily;
  if (!d || d.time.length <= day) return `<div class="tip">Không lấy được thời tiết – gợi ý chỉ theo mùa vụ.</div>`;
  const c = day === 0 ? S.weather.current : null;
  const co = (v) => v != null; // Open-Meteo đôi khi thiếu số liệu (null)
  const [icon, desc] = wmo(d.weather_code[day]);
  const lk = loiKhuyen(day);
  return `<details class="tip ${lk ? (lk.huong === "nong" ? "rain" : "hot") : ""}">
    <summary><span class="t1">${icon} ${day ? "Ngày mai" : "Hôm nay"}: ${desc.toLowerCase()} · ${Math.round(d.temperature_2m_min[day])}–${Math.round(d.temperature_2m_max[day])}°</span>
      <span class="t2">${lk ? `<b>${lk.text}</b> – ${esc(lk.lyDo)}` : "Thời tiết dễ chịu – món nào cũng hợp"}</span></summary>
    <div class="tip-more">${[co(d.precipitation_sum[day]) && `🌧️ Mưa ${d.precipitation_sum[day]} mm${co(d.precipitation_probability_max[day]) ? ` (khả năng ${d.precipitation_probability_max[day]}%)` : ""}`,
      co(d.wind_speed_10m_max[day]) && `💨 Gió ${Math.round(d.wind_speed_10m_max[day])} km/h`, co(d.uv_index_max[day]) && `🔆 UV ${Math.round(d.uv_index_max[day])}`].filter(Boolean).join(" · ")}${c ? ` · Lúc này ${Math.round(c.temperature_2m)}°, ẩm ${c.relative_humidity_2m}%` : ""}</div>
  </details>`;
}

const ICON_DAM = { ca: "🐟", hai_san: "🦐", heo: "🥩", ga: "🍗", bo: "🥩", trung_dau: "🥚" };
const ICON_VAI = { rau: "🥬", canh: "🍲", lau: "🫕", nuong: "🔥", trang_mieng: "🍮", mot_to: "🍜", do_uong: "🥤", an_vat: "🥨", dua_kem: "🥒" };
// Biểu tượng theo nguyên liệu trong tên món (đúng hơn nhóm đạm), rồi mới theo nhóm đạm / vai trong mâm.
const ICON_TEN = [[/ếch/, "🐸"], [/cua|ghẹ|riêu/, "🦀"], [/mực/, "🦑"], [/tôm/, "🦐"], [/ốc|nghêu|ngao|sò|hến|hàu/, "🐚"],
  [/vịt/, "🦆"], [/gà/, "🍗"], [/(^|\s)(cá|lươn)(\s|$)/, "🐟"], [/(^|\s)(bò|dê|cừu)(\s|$)/, "🥩"], [/trứng/, "🥚"],
  [/đậu (phụ|hũ)|tàu hũ/, "🧈"], [/nấm/, "🍄"]];
function iconOf(d) {
  const v = vaiOf(d);
  if (v === "man" || v === "rau") {
    const t = d.ten_mon.toLowerCase(), hit = ICON_TEN.find(([re]) => re.test(t));
    if (hit && (v === "man" || (hit[1] === "🍄" && t.startsWith("nấm")))) return hit[1];
  }
  return v === "man" ? ICON_DAM[damOf(d)] || "🍽️" : ICON_VAI[v] || "🍽️";
}
const VAI_NGAN = { man: "Mặn", rau: "Rau", canh: "Canh", lau: "Lẩu", nuong: "Nướng", mot_to: "Một tô", trang_mieng: "Tráng miệng", do_uong: "Đồ uống", an_vat: "Ăn vặt", dua_kem: "Ăn kèm" };

// Ảnh món: mã ảnh trên CDN Cookpad, ghép URL theo cỡ (CDN tự cắt, ảnh nhỏ chỉ vài KB).
// anh_id là mã ảnh CDN Cookpad (ghép URL theo cỡ) hoặc URL ảnh đầy đủ (Món Ngon Mỗi Ngày).
const anhUrl = (ma, w, h) => S.anh[ma] && (/^https?:/.test(S.anh[ma].anh_id) ? S.anh[ma].anh_id
  : `https://img-global.cpcdn.com/recipes/${S.anh[ma].anh_id}/${w}x${h}cq70/photo.webp`);
const tenNguon = (url) => /monngonmoingay/.test(url || "") ? "Món Ngon Mỗi Ngày" : /vinmec/.test(url || "") ? "Vinmec"
  : /dienmayxanh/.test(url || "") ? "Điện máy XANH – Vào bếp" : "Cookpad";
// Ô vuông nhỏ: ảnh nếu có, biểu tượng nằm dưới để hiện khi ảnh lỗi/chưa tải.
const thumb = (d, cls = "") => `<span class="ic ${cls}">${iconOf(d)}${S.anh[d.ma_mon]
  ? `<img src="${anhUrl(d.ma_mon, 112, 112)}" alt="" loading="lazy" onerror="this.remove()">` : ""}</span>`;

// Dòng phụ dưới tên món: chỉ những gì giúp quyết định nhanh.
function metaMon(d, du) {
  const p = [], dg = dgMon(d.ma_mon);
  if (vaiOf(d) === "dua_kem") return `ăn kèm${d.thoi_gian_phut ? ` · làm trước ~${String(Math.round(d.thoi_gian_phut / 30) / 2).replace(".", ",")} tiếng` : ""}`;
  if (dg.y === 1 || dg.tim) p.push(`<span class="peak">${dg.tim ? "♥" : ""}${dg.y === 1 ? "👍" : ""}</span>`);
  if (d.season === 2) p.push(`<span class="peak">Đang rộ</span>`);
  else if (d.nhiet === "nong") p.push(`<span class="hot">Nóng</span>`);
  else if (d.nhiet === "mat") p.push(`<span class="cool">Mát</span>`);
  const ly = luuYBau(d, S.ngayXem || 0);
  if (ly.some((x) => x.muc === "tranh")) p.push(`<span class="hot">🤰 bầu nên tránh</span>`);
  else if (ly.some((x) => x.muc === "han_che")) p.push(`<span class="hot">🤰 hạn chế</span>`);
  if (chinhCua(d).some(trongTu)) p.push(`<span class="tl-co">🧊 có trong tủ</span>`);
  if (d.thoi_gian_phut) p.push(`${d.thoi_gian_phut}′`);
  if (du) p.push("nấu thêm phần cho tối");
  else if (d.do_kho && !du) p.push((LABEL.do_kho[d.do_kho] || d.do_kho).toLowerCase());
  if (!hopTre(d)) p.push("cân nhắc cho bé");
  return p.join(" · ");
}

// Món giữ lại khi Đổi: món đã chọn, và món trưa chủ nhà bật "dư tối" (giữ ngầm, không tính là đã chọn).
// Món ăn với bún tự nấu dư (không do chủ nhà bật) vẫn đổi được.
const giuMon = (meals, chon, k, d) => chon[k].has(d.ma_mon) || (k === "trua" && chon.du.includes(d.ma_mon));
function mealBlock(meals, k, chon) {
  const anLai = (d) => k === "toi" && laDu(meals, d.ma_mon), coDu = (meals.du || []).length > 0;
  const nau = meals[k].filter((d) => !anLai(d) && vaiOf(d) !== "dua_kem"); // đồ ăn kèm làm trước, không tính vào giờ nấu
  const phut = Math.max(0, ...nau.map((d) => Number(d.thoi_gian_phut) || 0));
  const conDoi = !meals[k].length || meals[k].some((d) => !anLai(d) && !giuMon(meals, chon, k, d));
  const bun = meals[k].some(anBun);
  const sub = bun ? (k === "trua" || !coDu ? [`${nau.length} món`, phut && `~${phut}′`, "ăn với bún, không cần canh", k === "trua" && coDu && "nấu một nồi ăn cả ngày"]
    : ["ăn tiếp món trưa với bún", `nấu thêm ${nau.length} món rau`, phut && `~${phut}′`])
    : meals.pho ? (k === "trua" ? ["một tô", phut && `~${phut}′`, "nấu dư nước dùng cho tối"]
    : [`${nau.length} món`, phut && `~${phut}′`, "canh thay bằng món nấu từ nước dùng trưa"])
    : k === "trua"
    ? [`${nau.length} món`, phut && `~${phut}′`, meals.lau && `dễ nấu, tối ăn ${tenMotNoi(meals)}`, coDu && "nấu thêm phần cho tối"]
    : meals.lau ? [`${tenMotNoi(meals)} + tráng miệng`, phut && `~${phut}′`]
    : coDu ? ["dùng tiếp món trưa", `nấu thêm ${nau.length} món`, phut && `~${phut}′`] : [`${nau.length} món`, phut && `~${phut}′`];
  return `<section class="meal">
    <div class="mh"><h3>${k === "trua" ? "🍚 Trưa" : "🌙 Tối"}<span class="sub">${[...sub].filter(Boolean).join(" · ")}</span></h3>
      ${conDoi ? `<button class="swap" data-swap="${k}">🔄 ${chon[k].size ? "Đổi món còn lại" : "Đổi"}</button>` : `<span class="chot">✓ Đã chốt bữa</span>`}</div>
    ${meals[k].map((d) => {
      const on = chon[k].has(d.ma_mon), lai = anLai(d);
      return `<div class="row ${lai ? "ghost" : ""} ${on ? "picked" : ""}">
        <a class="row-link" href="#/mon/${d.ma_mon}">${thumb(d)}
          <span class="tx"><b>${esc(d.ten_mon)}</b><span class="meta">${lai ? "Phần để dành từ bữa trưa"
            : k === "toi" && d.ma_mon === meals.kem ? "Nấu từ nước dùng phở trưa · thay canh"
            : metaMon(d, laDu(meals, d.ma_mon))}</span></span></a>
        ${k === "trua" && !meals.lau && !meals.pho && ["man", "canh", "rau"].includes(vaiOf(d)) ? `<button class="du-nut ${laDu(meals, d.ma_mon) ? "on" : ""}" data-du="${d.ma_mon}"
          aria-pressed="${laDu(meals, d.ma_mon)}" title="${laDu(meals, d.ma_mon) ? "Thôi nấu dư" : "Nấu dư, tối ăn tiếp món này"}">🍲<small>dư tối</small></button>` : ""}
        <button class="xoa" data-xoa="${k}" data-ma="${d.ma_mon}" aria-label="Bỏ ${esc(d.ten_mon)} khỏi bữa" title="Bỏ món này khỏi bữa">✕</button>
        ${lai ? "" : `<button class="ck ${on ? "on" : ""}" data-chon="${k}" data-ma="${d.ma_mon}" aria-pressed="${on}"
          aria-label="${on ? "Bỏ chọn" : "Chọn"} ${esc(d.ten_mon)}" title="${on ? "Bỏ chọn" : "Chọn – giữ món này khi đổi các món còn lại"}">✓</button>`}
      </div>`;
    }).join("")}
    ${S.timBua?.k === k ? `<div class="tim-bua">${S.timBua.them ? '<p class="note">Thêm một món vào bữa (giữ các món đang có). Gợi ý sẵn món hợp bữa, hoặc gõ để tìm.</p>' : ""}<input id="tim-${k}" class="search" type="search" placeholder="Tìm món muốn nấu (ech om, canh chua…)" value="${esc(S.timBua.q)}">
        <div class="tim-kq" id="tim-kq-${k}">${ketQuaTim(k)}</div><button class="link" data-tim-dong>Đóng</button></div>`
      : `<div class="tim-nut"><button class="tim-mo" data-tim="${k}">🔍 Thèm món khác? Tìm và chọn</button><button class="tim-mo them" data-them="${k}">＋ Thêm món (có khách)</button></div>`}
  </section>`;
}
// Chọn món bằng tìm kiếm (thèm món, chắc chắn nấu): món chọn thành "đã chọn" của bữa, các món chưa chọn ghép lại theo quy tắc.
const VAI_TIM = { trua: ["man", "rau", "canh", "mot_to"], toi: ["man", "rau", "canh", "mot_to", "lau", "nuong"] };
function ketQuaTim(k) {
  const words = plain(S.timBua?.q || "").split(/\s+/).filter(Boolean);
  const day = S.ngayXem || 0, bua = S.meals[day]?.[k] || [];
  let l;
  if (!words.length) {
    if (!S.timBua?.them) return '<p class="note">Gõ tên món – không dấu cũng được.</p>';
    // Thêm món khi có khách: gợi ý món mặn / rau hợp với các món đang có trong bữa.
    const ranked = day ? S.rankedTomorrow : S.ranked, co = new Set([...(S.meals[day]?.trua || []), ...(S.meals[day]?.toi || [])].map((d) => d.ma_mon));
    const damCo = new Set(bua.filter((d) => vaiOf(d) === "man").map(damOf));
    l = ranked.filter((d) => d.score > -3 && ["man", "rau"].includes(vaiOf(d)) && !co.has(d.ma_mon) && !(vaiOf(d) === "man" && damCo.has(damOf(d))) &&
      hopBua(d, bua, { mo: 0, nuong: bua.some(laNuong) })).slice(0, 6);
  } else {
    // Gõ tìm: hiện số món khớp, mỗi lần 10 món, bấm "Xem thêm" để hiện tiếp.
    const tat = S.ranked.filter((d) => VAI_TIM[k].includes(vaiOf(d)) && words.every((w) => plain(d.ten_mon).includes(w)));
    const so = S.timBua.so || 10, con = tat.length - so;
    l = tat.slice(0, so);
    if (l.length) return `<p class="note">${tat.length} món</p>` + hangTim(l) +
      (con > 0 ? `<button class="link xem-them" data-xem-them>Xem thêm ${Math.min(con, 10)} món (còn ${con})</button>` : "");
  }
  return l.length ? hangTim(l)
    : '<p class="note">Không thấy món nào.</p>';
}
const hangTim = (l) => l.map((d) => `<button class="tim-mon" data-chon-tim="${d.ma_mon}">${thumb(d)}<span class="tx"><b>${esc(d.ten_mon)}</b>
      <span class="meta">${VAI_NGAN[vaiOf(d)] || ""}${d.thoi_gian_phut ? ` · ${d.thoi_gian_phut}′` : ""}</span></span><span class="add-tim">＋ Chọn</span></button>`).join("");

// Trà, nước uống: mỗi ngày pha một loại uống cả ngày. Loại uống hằng ngày được thì xoay vòng; loại nên xen kẽ
// (táo đỏ kỷ tử, gừng, atiso/râu ngô) chỉ vào ngày riêng để không uống liên tục.
const TRA_VONG = ["nuoc_voi", "tra_gao_lut_dau_den", "nuoc_che_xanh", "tra_hoa_cuc"];
const TRA_DOT = [["tra_atiso", "atiso"], null, ["nuoc_rau_ngo", "râu ngô"], null]; // mỗi đợt 2 tuần rồi nghỉ (uống lâu dễ mất khoáng)
const TRA_GHI = {
  nuoc_voi: "Mát, dễ tiêu – uống thay một phần nước lọc.",
  tra_gao_lut_dau_den: "Không caffeine, cả nhà uống được cả buổi tối.",
  nuoc_che_xanh: "Có caffeine: trẻ nhỏ uống nước lọc; người lớn tránh uống lúc đói và buổi tối.",
  tra_hoa_cuc: "Nhẹ, dịu, dễ ngủ.",
  tra_tao_do_ky_tu: "Uống vài lần mỗi tuần là đủ.",
  tra_gung_sa: "Trời mưa, mát nên pha gừng uống ấm. Người hay nóng trong thì hạn chế.",
  tra_atiso: "Đang trong đợt atiso (2 tuần rồi nghỉ 2 tuần).",
  nuoc_rau_ngo: "Đang trong đợt râu ngô (2 tuần rồi nghỉ 2 tuần).",
};
// Loại xen kẽ theo lịch của ngày thứ n (tính từ 1/1/1970): táo đỏ kỷ tử thứ 3, thứ 6; trong đợt atiso/râu ngô: thứ 2, thứ 5.
function traLich(n) {
  const thu = (n + 4) % 7, dot = TRA_DOT[Math.floor(n / 14) % 4];
  return [2, 5].includes(thu) ? "tra_tao_do_ky_tu" : dot && [1, 4].includes(thu) ? dot[0] : null;
}
function traNgay(day = 0) {
  // Có bầu: tạm dừng chè xanh (caffeine) và trà thảo mộc (Vinmec, NHS) – chỉ trà gạo lứt đậu đen (ngũ cốc rang).
  if (bau(day) && S.data.mon_an.some((d) => d.ma_mon === "tra_gao_lut_dau_den")) return "tra_gao_lut_dau_den";
  const n = Math.floor(Date.parse(dayStr(day) + "T00:00:00Z") / 864e5);
  const w = S.weather?.daily, tmax = w?.temperature_2m_max?.[day], mua = w?.precipitation_probability_max?.[day];
  const co = (ma) => S.data.mon_an.some((d) => d.ma_mon === ma);
  let ma = traLich(n);
  if (tmax != null && (tmax <= 27 || (mua >= 60 && tmax <= 30)) && n % 2 === 0) ma = "tra_gung_sa"; // mưa nhiều ngày liền: cách ngày
  if (!ma || !co(ma)) {
    // Vòng hằng ngày chỉ đếm ngày không có loại xen kẽ để bốn loại đều lượt.
    let i = 0;
    for (let k = 20454; k < n; k++) if (!traLich(k)) i++; // từ 1/1/2026
    ma = TRA_VONG[i % TRA_VONG.length];
  }
  return co(ma) ? ma : null;
}
function traBox(day = 0) {
  const ma = traNgay(day);
  if (!ma) return "";
  const ten = (m) => S.data.mon_an.find((d) => d.ma_mon === m)?.ten_mon || "";
  const mai = day ? null : traNgay(1);
  return `<a class="tra-card" href="#/mon/${ma}"><span class="tra-ic">🍵</span>
    <span class="tra-tx"><b><small>Trà ${day ? "mai" : "hôm nay"}:</small> ${esc(ten(ma))}</b>
      <span class="tra-ghi">${bau(day) ? "Đang có bầu: tạm dừng chè xanh và trà thảo mộc – " : ""}${esc(TRA_GHI[ma] || "")}${mai && mai !== ma ? ` · Mai: ${esc(ten(mai))}` : ""}</span></span>
    <span class="chev">›</span></a>`;
}

// Trái cây trong ngày: đang mùa, trồng quanh Phan Rang trước, hợp thời tiết, có sẵn trong tủ thì ưu tiên.
// Tính nóng/mát theo Đông y dân gian (Vinmec, Long Châu, Pharmacity) – chỉ ghi loại có nguồn nói rõ.
const TC_BO = new Set(["chuoi_xanh", "sau", "gac", "chanh_day"]); // dùng nấu ăn, không ăn tráng miệng
const TC_NONG = /sầu riêng|chôm chôm|mít|nhãn|vải/i, TC_MAT = /bưởi|thanh long|dứa|(^|\s)cam(\s|$)|hồng xiêm/i, TC_NUOC = /dưa hấu|dừa|nho/i;
const TC_VUNG = [[/Ninh Thuận|Phan Rang/, 3, "của Ninh Thuận"], [/Khánh Hòa|Bình Thuận/, 2, "tỉnh lân cận"], [/Lâm Đồng|Đà Lạt|Đắk Lắk/, 1, "Tây Nguyên"]];
function traiCay(day = 0) {
  const m = month(day), n = Math.floor(Date.parse(dayStr(day) + "T00:00:00Z") / 864e5);
  const w = S.weather?.daily, tmax = w?.temperature_2m_max?.[day], mua = w?.precipitation_probability_max?.[day];
  const nong = tmax >= 33, mat = tmax != null && (tmax <= 27 || mua >= 60);
  const ds = S.data.nguyen_lieu.filter((x) => x.nhom === "trái cây" && !TC_BO.has(x.ma) && x.thang[m - 1] > 0).map((x) => {
    let d = x.thang[m - 1] === 2 ? 3 : 1;
    const ly = x.thang[m - 1] === 2 ? ["đang rộ"] : [];
    const v = TC_VUNG.find(([re]) => re.test(x.vung || ""));
    if (v) { d += v[1]; ly.push(v[2]); }
    if (trongTu(x.ma)) { d += 4; ly.unshift("có trong tủ"); }
    const b = bau(day);
    if (b?.dau && x.ma === "thom") d -= 20; // 3 tháng đầu không ăn dứa (Vinmec)
    if (b && /bưởi|(^|\s)cam(\s|$)|quýt|chuối|nho/i.test(x.ten)) { d += 1; ly.push("tốt cho bà bầu"); }
    if (nong && (TC_MAT.test(tenNgan(x.ten)) || TC_NUOC.test(x.ten))) { d += 2; ly.push("mát, nhiều nước – hợp trời nóng"); }
    if (TC_NONG.test(x.ten)) { d -= nong ? 3 : 1; ly.push("tính nóng – ăn vừa phải"); }
    if (mat && TC_NUOC.test(x.ten)) d -= 1;
    d += ((n * 7 + x.ma.length * 13) % 5) / 2; // đổi thứ tự nhẹ theo ngày để không ngày nào cũng y hệt
    return { x, d, ly };
  }).sort((a, b) => b.d - a.d);
  return ds.slice(0, 2);
}
const tenNgan = (t) => t.replace(/ (Ninh Thuận|Phan Rang|Khánh Sơn|Đắk Lắk|Bảo Lộc|Đà Lạt|Cam Lâm)$/, "").replace(/ \(.*\)$/, "");
// Danh sách tháng có hàng / đang rộ, gom thành khoảng: "rộ T10–12, có T4–9".
function khoangThang(thang, muc) {
  const ts = thang.map((v, i) => (v === muc ? i + 1 : 0)).filter(Boolean), out = [];
  for (const t of ts) { const l = out[out.length - 1]; if (l && l[1] === t - 1) l[1] = t; else out.push([t, t]); }
  if (ts.length === 12) return "quanh năm";
  if (out.length > 1 && out[0][0] === 1 && out[out.length - 1][1] === 12) out[0][0] = out.pop()[0]; // T10–12 + T1–3 -> T10–3
  return out.map(([a, b]) => (a === b ? `T${a}` : `T${a}–${b}`)).join(", ");
}
// Tủ có sữa chua: gợi ý món sữa chua trộn trái cây có trong dữ liệu (hồng giòn trộn sữa chua…), ưu tiên trái cây đang chọn hôm nay rồi trái đang mùa.
function suaChuaTC(ds, day) {
  if (!trongTu("sua_chua")) return "";
  const thang = month(day), chon = new Set(ds.map(({ x }) => x.ma));
  const mon = S.data.mon_an.map((d) => ({ d, tc: (S.ingByDish[d.ma_mon] || []).map((r) => r.ma_nguyen_lieu).filter((c) => S.ing[c]?.nhom === "trái cây") }))
    .filter(({ d, tc }) => tc.length && (S.ingByDish[d.ma_mon] || []).some((r) => r.ma_nguyen_lieu === "sua_chua"))
    .map((m) => ({ ...m, diem: m.tc.some((c) => chon.has(c)) * 4 + m.tc.some((c) => trongTu(c)) * 2 + m.tc.some((c) => S.ing[c].thang[thang - 1]) }))
    .filter((m) => m.diem > 0).sort((a, b) => b.diem - a.diem);
  if (!mon.length) return "";
  return `<li><b>🥛 Có sữa chua trong tủ</b><small>ăn kèm trái cây: ${mon.slice(0, 2).map(({ d }) => `<a href="#/mon/${d.ma_mon}">${esc(d.ten_mon)}</a>`).join(", ")}</small></li>`;
}
function traiCayBox(day = 0) {
  const ds = traiCay(day);
  if (!ds.length) return "";
  const dong = ({ x, ly }) => {
    const ro = khoangThang(x.thang, 2), co = khoangThang(x.thang, 1), bq = S.bq[x.ma];
    return `<li><b>${esc(x.ten)}</b><small>${esc(ly.join(" · ") || "đang có")}</small>
      <span class="tc-mua">Mùa: ${ro ? `rộ ${ro}` : ""}${ro && co ? "; " : ""}${co ? (co === "quanh năm" ? co : `có ${co}`) : ""} · ${esc(x.vung || "")} · mua ở ${esc(String(x.noi_mua || "").replace(/\|/g, "/"))}</span>
      ${x.ghi_chu ? `<span class="tc-mua">${esc(x.ghi_chu)}</span>` : ""}
      ${bq?.chon ? `<span class="tc-mua">Chọn: ${esc(bq.chon)}</span>` : ""}</li>`;
  };
  return `<details class="tc-card">
    <summary><span class="tra-ic">🍎</span>
      <span class="tra-tx"><b><small>Trái cây ${day ? "mai" : "hôm nay"}:</small> ${esc(ds.map(({ x }) => tenNgan(x.ten)).join(" · "))}</b>
        <span class="tra-ghi">${esc(ds.map(({ x, ly }) => `${tenNgan(x.ten)}: ${ly.join(", ") || "đang có"}`).join(" · "))}</span></span>
      <span class="chev">›</span></summary>
    <ul class="tc-ds">${ds.map(dong).join("")}${suaChuaTC(ds, day)}</ul>
  </details>`;
}

// Rã đông cho ngày mai: một dòng, chạm để mở danh sách ngay tại chỗ, chạm lần nữa để thu lại.
function thawBox(moSan = false) {
  if (!S.meals[1]) return "";
  const cheDo = cheDoRaDong(), thang = [], list = thawList(S.meals[1], thang, cheDo);
  const nhacThang = thang.length ? `${thang.join(", ")}: lấy từ ngăn đá nấu thẳng, không cần rã đông` : "";
  if (!list.length) return `<div class="nhac"><span class="ic">🧊</span><span class="tx"><b>Rã đông</b>
    <span class="meta">${esc(nhacThang || (cheDo === "mua_mai" ? "Mai đi chợ mua tươi – không cần rã đông"
      : cheDo === "tu" ? "Ngăn đá không có đồ cần rã đông cho món ngày mai" : "Món ngày mai không cần rã đông thịt, cá"))}</span></span></div>`;
  const tom = list.slice(0, 3).map((x) => `${x.ten} ${x.qty}`).join(" · ") + (list.length > 3 ? ` · +${list.length - 3}` : "");
  return `<details class="nhac-d" ${moSan ? "open" : ""}>
    <summary class="nhac"><span class="ic">🧊</span>
      <span class="tx"><b>Rã đông tối nay cho mai${cheDo === "tu" ? "" : " nếu có sẵn"} (${list.length})</b><span class="meta">${esc(tom)}</span></span><span class="chev">›</span></summary>
    <div class="nhac-body">
      <p class="note">${cheDo === "tu" ? "Tối nay chuyển từ ngăn đá xuống ngăn mát:" : "Nếu có sẵn trong ngăn đá, tối nay chuyển xuống ngăn mát:"}</p>
      <ul class="thaw">${list.map((x) => `<li><span><b>${esc(x.ten)}</b><small>${esc(x.mon)}</small></span><span>${esc(x.qty)}</span></li>`).join("")}</ul>
      ${nhacThang ? `<p class="note">🦐 ${esc(nhacThang)}.</p>` : ""}
      <p class="note">Ngăn mát mất 12–24 giờ. Quên thì ngâm cả túi kín trong nước lạnh, 30 phút thay nước. Không rã đông ở nhiệt độ phòng.</p>
    </div>
  </details>`;
}

// Nhắc đồ trong tủ cần dùng sớm và bữa hôm nay đã dùng tới chưa.
function tlBox(meals) {
  const som = Object.keys(tuLanh()).filter((c) => S.ing[c] && canDungSom(c));
  if (!som.length) return "";
  const trongBuaNay = new Set(mealDishes(meals).flatMap(chinhCua).map(trongTu));
  const chua = som.filter((c) => !trongBuaNay.has(c)), ten = (l) => l.map((c) => S.ing[c].ten).join(", ");
  return `<a class="nhac tl-nhac" href="#/tu-lanh"><span class="ic">🧊</span>
    <span class="tx"><b>Tủ lạnh: ${som.length} thứ cần dùng sớm</b><span class="meta">${chua.length
      ? `Chưa có trong bữa: ${esc(ten(chua))} – chạm để chọn món`
      : `Bữa hôm nay đã dùng: ${esc(ten(som))}`}</span></span><span class="chev">›</span></a>`;
}

// ---------- Trang Nấu gì (hôm nay / ngày mai) ----------
const KHAC_HOP = [[["man"], 2], [["rau"], 2], [["canh"], 2], [["lau", "nuong"], 2], [["trang_mieng"], 2]];
function pageHome(day = 0) {
  S.ngayXem = day;
  const ranked = day ? S.rankedTomorrow : S.ranked;
  const meals = S.meals[day];
  const chon = chonOf(day);
  const m = month(day);
  const inSeason = S.data.nguyen_lieu.filter((n) => n.thang[m - 1] === 2);
  const shown = new Set(mealDishes(meals).map((p) => p.ma_mon));
  // Món khác cũng hợp: chia theo vai (mỗi vai 2 món) để cuối tuần không toàn lẩu/nướng.
  const others = KHAC_HOP.flatMap(([vai, n]) => ranked.filter((d) => !shown.has(d.ma_mon) && vai.includes(vaiOf(d))).slice(0, n));
  $app.innerHTML = `
    <div class="seg"><a href="#/" class="${day ? "" : "on"}">Hôm nay</a><a href="#/ngay-mai" class="${day ? "on" : ""}">Ngày mai</a></div>
    ${weatherTip(day)}
    ${bauCard(day)}
    ${day ? "" : nhacCaiApp()}
    ${mealBlock(meals, "trua", chon)}
    ${mealBlock(meals, "toi", chon)}
    ${traBox(day)}
    ${traiCayBox(day)}
    ${day ? "" : tlBox(meals)}
    ${thawBox(day === 1)}
    ${nhacDiCho()}
    <h4>Đang vào mùa tháng ${m}</h4>
    <div class="hs">${inSeason.map((n) => `<a class="chip peak" href="#/lich/${n.ma}">${esc(n.ten)}</a>`).join("") || '<span class="muted">Chưa có dữ liệu</span>'}</div>
    <h4>Món khác cũng hợp</h4>
    <div class="hs">${others.map((d) => `<a class="card2" href="#/mon/${d.ma_mon}">${S.anh[d.ma_mon]
      ? `<span class="c2img"><img src="${anhUrl(d.ma_mon, 320, 200)}" alt="" loading="lazy" onerror="this.parentNode.remove()"></span>` : thumb(d)}
      <b>${esc(d.ten_mon)}</b><small>${VAI_NGAN[vaiOf(d)] || ""} · ${d.score > 0 ? "+" : ""}${d.score} điểm</small></a>`).join("")}</div>`;
  $app.querySelectorAll("[data-chon]").forEach((btn) => (btn.onclick = () => {
    const k = btn.dataset.chon, ma = btn.dataset.ma;
    if (chon[k].has(ma)) chon[k].delete(ma); else chon[k].add(ma);
    saveChon(day, chon);
    pageHome(day);
  }));
  $app.querySelectorAll("[data-xoa]").forEach((btn) => (btn.onclick = () => {
    const ma = btn.dataset.ma, ten = (ranked.find((d) => d.ma_mon === ma) || {}).ten_mon || "món";
    const c = chonOf(day), m = S.meals[day];
    const truoc = { m: { ...m, trua: [...m.trua], toi: [...m.toi], du: [...(m.du || [])] },
      c: { trua: new Set(c.trua), toi: new Set(c.toi), bo: { trua: new Set(c.bo.trua), toi: new Set(c.bo.toi) }, du: [...c.du] } };
    xoaKhoiBua(ma, btn.dataset.xoa, day); pageHome(day);
    baoHoanTac(`Đã bỏ ${ten}`, () => { saveChon(day, truoc.c); datBua(day, truoc.m); if (location.hash === "#/" || location.hash === "") pageHome(day); });
  }));
  $app.querySelectorAll("[data-du]").forEach((btn) => (btn.onclick = () => { nauDu(btn.dataset.du, day); pageHome(day); }));
  $app.querySelectorAll("[data-them]").forEach((b) => (b.onclick = () => { S.timBua = { k: b.dataset.them, q: "", them: true }; pageHome(day); }));
  $app.querySelectorAll("[data-tim]").forEach((b) => (b.onclick = () => {
    S.timBua = { k: b.dataset.tim, q: "" }; pageHome(day);
    document.getElementById(`tim-${b.dataset.tim}`)?.focus();
  }));
  const dong = $app.querySelector("[data-tim-dong]");
  if (dong) dong.onclick = () => { S.timBua = null; pageHome(day); };
  const ganChon = () => $app.querySelectorAll("[data-chon-tim]").forEach((b) => (b.onclick = () => {
    const { k, them } = S.timBua;
    S.timBua = null;
    if (them) themVaoBua(b.dataset.chonTim, k, day); else duaVaoBua(b.dataset.chonTim, k, day);
    pageHome(day);
  }));
  const ip = S.timBua && document.getElementById(`tim-${S.timBua.k}`);
  const veKq = () => {
    document.getElementById(`tim-kq-${S.timBua.k}`).innerHTML = ketQuaTim(S.timBua.k); ganChon();
    const x = $app.querySelector("[data-xem-them]"); if (x) x.onclick = () => { S.timBua.so = (S.timBua.so || 10) + 10; veKq(); };
  };
  if (ip) { ip.oninput = () => { S.timBua.q = ip.value; S.timBua.so = 10; veKq(); }; veKq(); }
  else ganChon();
  $app.querySelectorAll("[data-swap]").forEach((btn) => (btn.onclick = () => {
    const k = btn.dataset.swap;
    const giu = (b) => meals[b].filter((d) => giuMon(meals, chon, b, d));
    // Đưa món vừa hiện về cuối danh sách đã xem (kể cả món đã xem từ trước) để lần đổi này không ra lại.
    meals[k].filter((d) => !giuMon(meals, chon, k, d) && (k === "trua" || !laDu(meals, d.ma_mon)))
      .forEach((d) => { S.shown[day][k].delete(d.ma_mon); S.shown[day][k].add(d.ma_mon); });
    // Đổi trưa: giữ món đã chọn của trưa; tối giữ lẩu (nếu có) hoặc món đã chọn, phần còn lại tính lại theo trưa mới.
    // Đổi tối: giữ nguyên trưa và món đã chọn của tối.
    const keep = k === "trua" ? { trua: giu("trua"), toi: meals.lau ? meals.toi : giu("toi"), bo: chon.bo, du: chon.du }
      : { trua: meals.trua, toi: giu("toi"), bo: chon.bo, du: chon.du };
    let next = pickMeals(ranked, day, keep);
    const moi = (b) => next[b].filter((d) => !giuMon(next, chon, b, d)).length;
    if (!moi(k)) { S.shown[day][k].clear(); next = pickMeals(ranked, day, keep); } // hết món thì quay vòng
    datBua(day, next);
    pageHome(day);
  }));
}

// Lưu bữa mới của một ngày; ngày sau (đã lên thực đơn) có món trùng món mới thì gợi ý lại ngày đó (giữ món đã chọn).
// Thông báo nhỏ có nút Hoàn tác (bấm nhầm ✕ trên điện thoại). Tự ẩn sau 4 giây; đóng sớm bằng ✕,
// vuốt ngang/xuống, chạm ra ngoài hoặc cuộn trang quá 40px.
function baoHoanTac(text, hoan) {
  document.querySelector(".bao")?.dong();
  const el = document.createElement("div");
  el.className = "bao"; el.setAttribute("role", "status");
  el.innerHTML = `<span>${esc(text)}</span><button class="hoan">↶ Hoàn tác</button><button class="dong" aria-label="Đóng">✕</button>`;
  const ngoai = (e) => { if (!el.contains(e.target)) el.dong(); };
  const y = scrollY, cuon = () => { if (Math.abs(scrollY - y) > 40) el.dong(); }; // trang còn trôi quán tính thì chưa đóng
  let hen = 0;
  el.dong = () => {
    clearTimeout(hen); el.remove();
    document.removeEventListener("pointerdown", ngoai, true); removeEventListener("scroll", cuon);
  };
  el.querySelector(".hoan").onclick = () => { el.dong(); hoan(); };
  el.querySelector(".dong").onclick = el.dong;
  // Vuốt: kéo theo ngón tay, quá 40px thì đóng, chưa tới thì trả về chỗ cũ.
  let x0 = null, y0 = 0;
  el.onpointerdown = (e) => { if (e.target.tagName !== "BUTTON") { x0 = e.clientX; y0 = e.clientY; el.setPointerCapture(e.pointerId); } };
  el.onpointermove = (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = Math.max(0, e.clientY - y0);
    el.style.transform = `translate(calc(-50% + ${dx}px), ${dy}px)`; el.style.opacity = String(1 - Math.min(1, Math.max(Math.abs(dx), dy) / 120));
  };
  el.onpointerup = el.onpointercancel = (e) => {
    if (x0 === null) return;
    const xa = Math.max(Math.abs(e.clientX - x0), e.clientY - y0) > 40;
    x0 = null;
    if (xa) el.dong(); else { el.style.transform = ""; el.style.opacity = ""; }
  };
  document.body.appendChild(el);
  hen = setTimeout(el.dong, 4000);
  setTimeout(() => { document.addEventListener("pointerdown", ngoai, true); addEventListener("scroll", cuon, { passive: true }); }, 0);
}
function datBua(day, next) {
  S.meals[day] = next;
  saveBua(day);
  if (day === 0) recordHistory(mealDishes(next).map((d) => d.ma_mon));
  const moi = new Set(mealDishes(next).map((d) => d.ma_mon));
  for (let j = day + 1; j < S.meals.length; j++) {
    const m = S.meals[j], ch = chonOf(j);
    if (!m || !mealDishes(m).some((d) => moi.has(d.ma_mon) && !ch.trua.has(d.ma_mon) && !ch.toi.has(d.ma_mon))) continue;
    const r = rankDishes(j);
    if (j === 1) S.rankedTomorrow = r;
    S.meals[j] = pickMeals(r, j, monDaChon(r, j));
    saveBua(j);
  }
}

// Món kho/hầm/om đang có ở bữa kia: nấu một lần ăn cả ngày (trưa nấu dư cho tối) – giữ ở cả hai bữa, không gỡ khỏi bữa kia.
function giuBuaKia(chon, m, d, k) {
  chon.bo.trua.delete(d.ma_mon); chon.bo.toi.delete(d.ma_mon);
  const kia = k === "trua" ? "toi" : "trua";
  if (khoHam(d) && m?.[kia].some((x) => x.ma_mon === d.ma_mon)) chon[kia].add(d.ma_mon); else chon[kia].delete(d.ma_mon);
}
// Sửa bữa theo thao tác của chủ nhà: chỉ đụng tới đúng bữa đang thao tác, bữa kia giữ y nguyên (chỉ nút Đổi mới ghép lại
// món chưa chọn). Bữa trống hẳn, hoặc tối vừa bỏ lẩu, mất phần ăn tiếp thì ghép lại riêng bữa đó.
const banBua = (m) => ({ ...m, trua: [...m.trua], toi: [...m.toi], du: [...(m.du || [])] });
function ghepMotBua(day, k, giuK, m = S.meals[day]) {
  const ranked = day ? S.rankedTomorrow : S.ranked, chon = chonOf(day), kia = k === "trua" ? "toi" : "trua";
  const r = pickMeals(ranked, day, { [k]: giuK, [kia]: m[kia], bo: chon.bo, du: chon.du });
  r[kia] = m[kia];
  if (k === "toi") { r.pho = m.pho; r.du = r.du.filter((ma) => m.trua.some((d) => d.ma_mon === ma)); }
  else { r.lau = m.lau; r.kem = m.kem; r.du = m.du.filter((ma) => r.trua.some((d) => d.ma_mon === ma)); }
  datBua(day, r);
}
// Tối vừa mất phần ăn tiếp (bỏ/đổi món dư ở trưa): thiếu vai nào thì ghép lấp đúng vai đó, các món còn lại của tối giữ nguyên.
function lapToi(day, vaiTruoc) {
  const m = S.meals[day];
  if (!m || m.lau || !vaiTruoc.some((v) => !m.toi.some((d) => vaiOf(d) === v))) return;
  ghepMotBua(day, "toi", m.toi, m);
}
const vaiToi = (m) => [...new Set(m.toi.filter((d) => !["dua_kem", "trang_mieng"].includes(vaiOf(d))).map(vaiOf))];
// Món có ở cả trưa và tối là món nấu dư trưa ăn tiếp tối; món nấu dư không còn ở trưa thì bỏ phần ở tối.
function chinhDu(m) {
  const cu = new Set(m.du);
  m.du = [...new Set([...m.du, ...m.toi.filter((d) => m.trua.some((x) => x.ma_mon === d.ma_mon)).map((d) => d.ma_mon)])]
    .filter((ma) => m.trua.some((d) => d.ma_mon === ma));
  m.toi = m.toi.filter((d) => !cu.has(d.ma_mon) || m.du.includes(d.ma_mon));
  m.lau = m.toi.some(motNoi);
  if (m.pho && !m.trua.some((d) => d.ma_mon === m.pho)) m.pho = null;
  if (m.kem && !m.toi.some((d) => d.ma_mon === m.kem)) m.kem = null;
  return m;
}
// Đưa một món vào bữa (Tìm và chọn, tab Tủ lạnh, trang món): món thành "đã chọn", thay món CHƯA chọn cùng vai trong bữa đó
// (món đã chọn cùng vai giữ lại – chọn thêm). Lẩu/nướng thay cả bữa tối (giữ tráng miệng); món thường thì bỏ lẩu/nướng.
function duaVaoBua(ma, k, day = 0) {
  const ranked = day ? S.rankedTomorrow : S.ranked, chon = chonOf(day), m = banBua(S.meals[day]);
  const d = ranked.find((x) => x.ma_mon === ma); if (!d) return;
  const v = vaiOf(d), lauCu = m.lau;
  giuBuaKia(chon, m, d, k);
  // Món đổi kiểu bữa: món ăn với bún (nấu một nồi ăn cả ngày) – ghép lại cả ngày, giữ món đã chọn;
  // trưa đổi giữa một tô và bữa cơm – ghép lại riêng trưa, giữ món đã chọn.
  if (k === "trua" && anBun(d)) {
    chon.trua.add(ma); saveChon(day, chon);
    return datBua(day, pickMeals(ranked, day, monDaChon(ranked, day)));
  }
  const motTo = (x) => vaiOf(x) === "mot_to";
  if (k === "trua" && (motTo(d) || m.trua.some((x) => motTo(x) && !chon.trua.has(x.ma_mon)))) {
    chon.trua.add(ma); saveChon(day, chon);
    return ghepMotBua(day, "trua", [...m.trua.filter((x) => chon.trua.has(x.ma_mon) && x.ma_mon !== ma && (!motTo(d) || !motTo(x))), d], m);
  }
  const bo = (x) => x.ma_mon !== ma && (MOT_NOI.includes(v) ? vaiOf(x) !== "trang_mieng" : motNoi(x) ||
    (vaiOf(x) === v && !chon[k].has(x.ma_mon) && !(k === "toi" && laDu(m, x.ma_mon))));
  for (const x of m[k]) if (bo(x)) chon[k].delete(x.ma_mon);
  m[k] = theoVai([...m[k].filter((x) => !bo(x)), ...(m[k].some((x) => x.ma_mon === ma) ? [] : [d])]);
  chon[k].add(ma);
  saveChon(day, chon);
  chinhDu(m);
  if (k === "toi" && lauCu && !m.lau) return ghepMotBua(day, "toi", m.toi, m); // tối đổi từ lẩu sang cơm: ghép thêm món cho đủ bữa
  const vt = vaiToi(S.meals[day]);
  datBua(day, m);
  if (k === "trua") lapToi(day, vt);
}

// Thêm món vào bữa (có khách): giữ mọi món đang có, chỉ món thêm thành "đã chọn"; bữa kia không đổi.
function themVaoBua(ma, k, day = 0) {
  const ranked = day ? S.rankedTomorrow : S.ranked, chon = chonOf(day), m = banBua(S.meals[day]);
  const d = ranked.find((x) => x.ma_mon === ma); if (!d) return;
  giuBuaKia(chon, m, d, k);
  if (!m[k].some((x) => x.ma_mon === ma)) m[k] = theoVai([...m[k], d]);
  chon[k].add(ma);
  saveChon(day, chon);
  datBua(day, chinhDu(m));
}

// Nút "dư tối" ở món trưa (chọn được nhiều món): bật thì tối ăn tiếp món đó (tối bớt một món chưa chọn cùng loại);
// bấm lại thì bỏ phần ăn tiếp, tối ghép món thay cho đủ bữa. Bữa trưa không đổi.
function nauDu(ma, day = 0) {
  const chon = chonOf(day), m = banBua(S.meals[day]);
  const d = m.trua.find((x) => x.ma_mon === ma); if (!d) return;
  const bat = !laDu(m, ma);
  chon.du = bat ? [...chon.du.filter((x) => x !== ma), ma] : chon.du.filter((x) => x !== ma);
  chon.toi.delete(ma);
  if (bat) chon.bo.toi.delete(ma);
  saveChon(day, chon);
  if (bat) {
    // Phần ăn tiếp thay MỘT món chưa chọn cùng loại (tối 4 người vẫn đủ món, ví dụ món mặn thứ hai hợp bé).
    const thay = m.toi.find((x) => x.ma_mon !== ma && vaiOf(x) === vaiOf(d) && !chon.toi.has(x.ma_mon) && !laDu(m, x.ma_mon));
    m.toi = theoVai([d, ...m.toi.filter((x) => x.ma_mon !== ma && x !== thay)]);
    m.du = [...m.du, ma];
    return datBua(day, m);
  }
  m.du = m.du.filter((x) => x !== ma);
  m.toi = m.toi.filter((x) => x.ma_mon !== ma);
  ghepMotBua(day, "toi", m.toi, m);
}
// Bỏ một món khỏi bữa (nút ✕): chỉ gỡ đúng món đó, các món khác giữ nguyên (không tự chốt, không tự lấp);
// món đã bỏ không gợi ý lại trong ngày. Bỏ món kho ở trưa thì bỏ luôn phần ăn tiếp ở tối; bỏ phần ăn tiếp ở tối thì trưa vẫn nấu.
function xoaKhoiBua(ma, k, day = 0) {
  const chon = chonOf(day), m = { ...S.meals[day] }, vt = vaiToi(m);
  chon[k].delete(ma); chon.bo[k].add(ma);
  if (laDu(m, ma)) {
    chon.du = chon.du.filter((x) => x !== ma);
    if (k === "trua") { m.toi = m.toi.filter((d) => d.ma_mon !== ma); chon.toi.delete(ma); }
    m.du = m.du.filter((x) => x !== ma);
  }
  m[k] = m[k].filter((d) => d.ma_mon !== ma);
  if (k === "trua" && ma === m.pho) m.pho = null;
  if (k === "toi") { if (ma === m.kem) m.kem = null; m.lau = m.toi.some(motNoi); }
  saveChon(day, chon);
  if (!monChinhBua(m[k]).length) ghepMotBua(day, k, [], m); // bỏ hết món chính của bữa: gợi ý lại riêng bữa đó (không ra lại món đã bỏ)
  else datBua(day, m);
  if (k === "trua") lapToi(day, vt); // bỏ món dư ở trưa: tối lấp lại vai vừa mất
}

// ---------- Trang món ----------
// Thanh mùa vụ cho các nguyên liệu của món có mùa rõ rệt (bỏ qua loại có quanh năm như bột gạo, thịt heo).
function seasonBlock(ma) {
  const m = month();
  const seen = new Set();
  const rows = (S.ingByDish[ma] || [])
    .filter((r) => r.ma_nguyen_lieu && r.vai_tro !== "gia_vi" && !seen.has(r.ma_nguyen_lieu) && seen.add(r.ma_nguyen_lieu))
    .map((r) => ({ ten: r.ten_hien_thi, chinh: r.vai_tro === "chinh",
      thang: Array.from({ length: 12 }, (_, i) => seasonOf(r.ma_nguyen_lieu, i + 1)) }))
    .filter((r) => r.thang.some((v) => v !== 1))
    .sort((a, b) => b.chinh - a.chinh)
    .slice(0, 5);
  if (!rows.length) return `<p class="note">Nguyên liệu của món này có quanh năm.</p>`;
  return `<div class="box">${rows.map((r) => `<div class="srow"><span>${esc(r.ten)}</span>${thangBar(r.thang, m)}</div>`).join("")}
    <div class="srow lbl"><span></span>${thangBar(null, m)}</div></div>
    <p class="note">Đậm: đang rộ · nhạt: có hàng · xám: trái mùa · khung: tháng ${m}.</p>`;
}
// Dải 12 ô theo tháng (thang = null: dòng số tháng).
const thangBar = (thang, m) => `<span class="bar">${Array.from({ length: 12 }, (_, i) =>
  thang ? `<i class="v${thang[i]} ${i + 1 === m ? "cur" : ""}"></i>` : `<i class="n ${i + 1 === m ? "cur" : ""}">${i + 1}</i>`).join("")}</span>`;

// Thanh phản hồi: đã nấu, ngon / không hợp, yêu thích. moiXong: vừa bấm "Xong" ở chế độ nấu.
function thanhDanhGia(d, moiXong) {
  const dg = dgMon(d.ma_mon), nau = dg.nau || [], hom = nau.includes(dayStr(0)), tlDung = [...new Set(chinhCua(d).map(trongTu).filter(Boolean))];
  const lan = nau.length ? `Nhà đã nấu ${nau.length} lần, gần nhất ${nau.at(-1).slice(8, 10)}/${Number(nau.at(-1).slice(5, 7))}` : "Nhà chưa nấu món này";
  return `<div class="dg ${moiXong && !dg.y ? "hoi" : ""}">
    ${moiXong && !dg.y ? `<p class="dg-hoi">Đã ghi là nấu hôm nay. Món này cả nhà thấy thế nào?</p>` : ""}
    <div class="dg-nut">
      <button data-dg="nau" class="${hom ? "on" : ""}">✓ Đã nấu</button>
      <button data-dg="ngon" class="${dg.y === 1 ? "on" : ""}" aria-pressed="${dg.y === 1}">👍 Ngon</button>
      <button data-dg="khong" class="${dg.y === -1 ? "on xau" : ""}" aria-pressed="${dg.y === -1}">👎 Không hợp</button>
      <button data-dg="tim" class="${dg.tim ? "on" : ""}" aria-pressed="${!!dg.tim}" aria-label="Yêu thích">${dg.tim ? "♥" : "♡"}</button>
    </div>
    ${hom && tlDung.length ? `<p class="dg-tl">🧊 Trong tủ còn ghi: ${esc(tlDung.map((c) => S.ing[c].ten).join(", "))}
      <button class="link" data-dung="1">Đã dùng hết – bỏ khỏi tủ</button></p>` : ""}
    <p class="src">${lan}${dg.y === -1 ? " · sẽ hầu như không được gợi ý nữa" : dg.y === 1 ? " · được ưu tiên gợi ý" : ""}</p>
  </div>`;
}

// Món này có trong bữa nào hôm nay / ngày mai.
function trongBua(ma) {
  for (const [day, ten] of [[0, "nay"], [1, "mai"]]) {
    const m = S.meals[day];
    if (!m) continue;
    if (m.trua.some((d) => d.ma_mon === ma)) return `Trưa ${ten}`;
    if (m.toi.some((d) => d.ma_mon === ma)) return `Tối ${ten}`;
  }
  return "";
}

const steps = (d) => String(d.cach_lam || "").split("\n").map((s) => s.replace(/^\d+\.\s*/, "").trim()).filter(Boolean);
const MUA_CHU = { 2: ["Rộ", "peak"], 1: ["Có hàng", ""], 0: ["Trái mùa", "muted"] };

// Trang món: lưu ý cho bà bầu (kèm nguồn).
function bauMon(d) {
  const b = bau(S.ngayXem || 0);
  if (!b) return "";
  const ly = luuYBau(d, S.ngayXem || 0);
  const nguon = [...new Set(ly.flatMap((x) => x.nguon))].map((k) => `<a href="${NGUON_BAU[k][1]}" target="_blank" rel="noopener">${esc(NGUON_BAU[k][0])}</a>`).join(" · ");
  if (!ly.length) return totChoBau(d) ? `<p class="note bau-ok">🤰 Tốt cho bà bầu (rau xanh thẫm, thịt bò, cá hồi, măng tây – <a href="${NGUON_BAU.vinmec2[1]}" target="_blank" rel="noopener">Vinmec</a>).</p>` : "";
  const tranh = ly.some((x) => x.muc === "tranh");
  return `<div class="nhac bau-nhac ${tranh ? "tranh" : ""}"><span class="ic">🤰</span><span class="tx"><b>${tranh ? "Bà bầu nên tránh món này" : ly.some((x) => x.muc === "han_che") ? "Bà bầu lưu ý" : "Bà bầu: ghi chú"}</b>
    <span class="meta2">${ly.map((x) => esc(x.ly)).join("; ")}. Nguồn: ${nguon}</span></span></div>`;
}
// Thẻ trên trang chính khi đang có bầu.
function bauCard(day) {
  const b = bau(day);
  if (!b) return "";
  return `<a class="nhac bau-nhac" href="#/ba-bau"><span class="ic">🤰</span><span class="tx"><b>Đang mang thai tuần ${b.tuan}${b.dau ? " · 3 tháng đầu" : ""}</b>
    <span class="meta2">Không gợi ý món có rượu, đồ sống/tái, gan, thuốc bắc${b.dau ? ", đu đủ xanh, dứa" : ""}; trà chỉ gợi ý gạo lứt đậu đen.</span></span><span class="chev">›</span></a>`;
}
// Cài đặt bà bầu: nhập tuần thai hiện tại, app tự tính tiếp theo ngày.
function pageBau() {
  const b = bau(0);
  const li = (k) => `<li><a href="${NGUON_BAU[k][1]}" target="_blank" rel="noopener">${esc(NGUON_BAU[k][0])}</a></li>`;
  $app.innerHTML = `<h1 class="ptitle">Bà bầu<small>Gợi ý món, trà, trái cây theo tuần thai – cả nhà dùng chung (đồng bộ)</small></h1>
    <div class="db-card">
      <p>${b ? `Đang bật: <b>tuần ${b.tuan}</b>${b.dau ? " (3 tháng đầu)" : ""}.` : "Chưa bật."}</p>
      <label>Tuần thai hiện tại <input id="bauTuan" type="number" min="0" max="42" inputmode="numeric" value="${b ? b.tuan : ""}" style="width:80px"></label>
      <p class="note">Tháng thứ 2 ≈ tuần 5–8. App tự cộng tuần theo ngày.</p>
      <button class="cta2" id="bauLuu">Lưu</button> ${b ? '<button class="link" id="bauTat">Tắt</button>' : ""}
    </div>
    <h4>Khi bật, app sẽ</h4>
    <ul class="bau-ds">
      <li><b>Không gợi ý</b> (chọn tay vẫn được, có cảnh báo): món có rượu/bia; thịt, cá, trứng sống hoặc tái; gan, pate; thuốc bắc, sâm; cá ngừ đại dương.</li>
      <li><b>3 tháng đầu</b> thêm: đu đủ xanh, dứa (món chính là dứa), rau chùm ngây; bớt đồ muối chua và món có dứa;
        hạn chế cua, ghẹ, khổ qua, rau ngót, rau răm (món chính gần như không gợi ý, có ít thì ghi "nên bỏ").</li>
      <li><b>Cá thu, cá ngừ</b>: tối đa khoảng 1 bữa/tuần (thủy ngân).</li>
      <li><b>Ưu tiên nhẹ</b> rau xanh thẫm, măng tây, thịt bò, cá hồi; trái cây cam, quýt, bưởi, chuối, nho.</li>
      <li><b>Trà</b>: chỉ gợi ý trà gạo lứt đậu đen; tạm dừng chè xanh (caffeine) và trà thảo mộc (atiso, râu ngô, vối, hoa cúc, kỷ tử, gừng sả).</li>
    </ul>
    <p class="note">Đây là gợi ý ăn uống theo các nguồn dưới đây, không thay lời khuyên của bác sĩ sản khoa – có tiền sử sảy thai, ốm nghén nặng hay bệnh nền thì hỏi bác sĩ.</p>
    <h4>Nguồn</h4><ul>${["vinmec", "vinmec2", "tra", "nhs", "fda", "tamanh", "pharmacity", "longchau"].map(li).join("")}</ul>`;
  document.getElementById("bauLuu").onclick = () => {
    const n = Number(document.getElementById("bauTuan").value);
    if (!(n >= 0 && n <= 42) || document.getElementById("bauTuan").value === "") { alert("Nhập tuần thai từ 0 đến 42"); return; }
    caiDat().bau = new Date(Date.parse(dayStr(0)) - n * 7 * 864e5).toISOString().slice(0, 10);
    luuCaiDat(); pageBau();
  };
  const tat = document.getElementById("bauTat");
  if (tat) tat.onclick = () => { if (!confirm("Tắt chế độ bà bầu?")) return; delete caiDat().bau; luuCaiDat(); pageBau(); };
}

function pageRecipe(ma, moiXong = false) {
  const d = S.ranked.find((x) => x.ma_mon === ma);
  if (!d) { $app.innerHTML = `<p>Không tìm thấy món.</p><a href="#/">‹ Về trang chính</a>`; return; }
  const base = Number(d.khau_phan_goc) || 4;
  const nBua = [0, 1].map((i) => S.meals[i] && [...S.meals[i].trua, ...S.meals[i].toi].some((x) => x.ma_mon === ma) ? soNguoiMon(S.meals[i], ma) : 0).find(Boolean);
  const n = S.servings[ma] ?? nBua ?? base; // món đang trong bữa: mặc định theo số người ăn bữa đó
  const factor = n / base;
  const rows = S.ingByDish[ma] || [];
  const unitName = d.loai === "do_uong" || d.loai === "trang_mieng" ? "phần" : "người";
  const tab = S.tabMon || "nl";
  const bua = trongBua(ma);
  const [mua, muaCls] = MUA_CHU[d.season] || MUA_CHU[1];
  const bqMon = [...new Set(rows.filter((r) => r.vai_tro === "chinh").flatMap((r) => String(r.ma_nguyen_lieu || "").split("|")))]
    .filter((c) => S.bq[c] && !NL_CHUNG.has(c));
  const nhom = [["chinh", "Chính"], ["phu", "Thêm"], ["gia_vi", "Gia vị"]]
    .map(([v, t]) => [t, rows.filter((r) => (r.vai_tro || "phu") === v)]).filter(([, l]) => l.length);
  const body = {
    nl: rows.length ? `
      <div class="ppl"><span>Khẩu phần</span><span class="st"><button id="minus" aria-label="Bớt">−</button><b>${n} ${unitName}</b><button id="plus" aria-label="Thêm">+</button></span></div>
      <div class="ing">${nhom.map(([t, l]) => `<div class="grp">${t}</div>${l.map((r) => {
        const g = giaGo(String(r.ma_nguyen_lieu).split("|")[0]);
        return `<div class="ir"><span class="${r.vai_tro === "chinh" ? "k" : ""}">${esc(r.ten_hien_thi)}
          ${g ? `<a class="go" href="${esc(g.url)}" target="_blank" rel="noopener" title="${esc(g.san_pham_go)}">${esc(giaChu(g))}</a>` : ""}</span>
          <span class="q">${esc(scaleQty(r, factor))}</span></div>`;
      }).join("")}`).join("")}</div>
      <p class="note">Gia vị và nước dùng tăng chậm hơn số người – nêm lại cho vừa.</p>
      ${bqMon.length ? `<h4 class="bq-h">💡 Bí quyết chọn nguyên liệu</h4><div class="bq">${bqMon.map((c, i) => bqBox(c, i === 0 && bqMon.length === 1)).join("")}</div>` : ""}`
      : `<p class="note">Chưa có bảng nguyên liệu.</p>`,
    cl: hasRecipe(d) ? `<ol class="steps">${steps(d).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`
      : `<div class="box">Cá Chef chưa có cách làm chi tiết cho món này.<br><a class="btn" href="${esc(d.nguon)}" target="_blank" rel="noopener">Xem trên Cookpad ↗</a></div>`,
    mv: `${seasonBlock(d.ma_mon)}
      <div class="box"><b>Điểm hôm nay: ${d.score}</b>
        ${d.reasons.length ? `<ul class="why">${d.reasons.map((r) => `<li>${esc(r.text)} <span class="${r.diem > 0 ? "plus" : "minus"}">${r.diem > 0 ? "+" : ""}${r.diem}</span></li>`).join("")}</ul>` : ""}</div>`,
  }[tab];
  $app.innerHTML = `
    <div class="rhead"><a class="back" href="#/" id="back">‹ Quay lại</a>${bua ? `<span class="pill">${bua}</span>` : ""}</div>
    ${S.anh[ma] ? `<figure class="anh"><img src="${anhUrl(ma, 800, 520)}" alt="${esc(d.ten_mon)}" onerror="this.parentNode.remove()">
      <figcaption>Ảnh: <a href="${esc(S.anh[ma].nguon_anh)}" target="_blank" rel="noopener">${esc(S.anh[ma].tac_gia && S.anh[ma].tac_gia !== tenNguon(S.anh[ma].nguon_anh) ? S.anh[ma].tac_gia + " · " : "")}${tenNguon(S.anh[ma].nguon_anh)}</a></figcaption></figure>` : ""}
    <div class="hero"><h1>${esc(d.ten_mon)}</h1>${d.mo_ta_ngan ? `<p>${esc(d.mo_ta_ngan)}</p>` : ""}</div>
    ${bauMon(d)}
    <div class="facts">
      <div><b>${d.thoi_gian_phut ? d.thoi_gian_phut + "′" : "–"}</b>thời gian</div>
      <div><b>${LABEL.do_kho[d.do_kho] || "–"}</b>độ khó</div>
      <div><b>${LABEL.nhiet[d.nhiet] || "–"}</b>${LABEL.dau_mo[d.dau_mo]?.toLowerCase() || "món"}</div>
      <div><b class="${muaCls}">${mua}</b>tháng ${month()}</div>
    </div>
    ${thanhDanhGia(d, moiXong)}
    ${!bua && ["man", "rau", "canh", "mot_to", "lau", "nuong"].includes(vaiOf(d)) ? `<div class="nau-nay"><span>Muốn nấu món này?</span>
      ${MOT_NOI.includes(vaiOf(d)) ? "" : `<button data-nau-bua="trua">＋ Trưa nay</button>`}<button data-nau-bua="toi">＋ Tối nay</button></div>` : ""}
    <div class="tabs2">${[["nl", "Nguyên liệu"], ["cl", "Cách làm"], ["mv", "Mùa vụ"]].map(([k, t]) =>
      `<button data-tab="${k}" class="${k === tab ? "on" : ""}">${t}</button>`).join("")}</div>
    ${body}
    ${TRA_GHI[d.ma_mon] ? `<p class="note">🍵 ${esc(TRA_GHI[d.ma_mon])} Không thêm đường, vẫn uống đủ nước lọc. Đang dùng thuốc điều trị lâu dài thì hỏi bác sĩ trước khi uống đều đặn loại thảo mộc nào.</p>` : ""}
    <p class="src">Tham khảo: <a href="${esc(d.nguon)}" target="_blank" rel="noopener">${tenNguon(d.nguon)}</a> · ${d.trang_thai === "da_nau_thu" || dgMon(d.ma_mon).nau?.length ? "đã nấu thử" : "chưa nấu thử"}</p>
    ${hasRecipe(d) ? `<a class="cta" href="#/nau/${d.ma_mon}">👩‍🍳 Bắt đầu nấu – từng bước</a>` : ""}`;
  document.getElementById("back").onclick = (e) => { if (history.length > 1) { e.preventDefault(); history.back(); } };
  const cta = $app.querySelector(".cta");
  if (cta) cta.onclick = (e) => { e.preventDefault(); location.replace(cta.getAttribute("href")); };
  $app.querySelectorAll("[data-dg]").forEach((b) => (b.onclick = () => {
    const dg = dgMon(ma), hom = dayStr(0), k = b.dataset.dg;
    if (k === "nau") saveDanhGia(ma, { nau: dg.nau?.includes(hom) ? dg.nau.filter((x) => x !== hom) : [...(dg.nau || []), hom] });
    if (k === "ngon") saveDanhGia(ma, { y: dg.y === 1 ? 0 : 1 });
    if (k === "khong") saveDanhGia(ma, { y: dg.y === -1 ? 0 : -1 });
    if (k === "tim") saveDanhGia(ma, { tim: !dg.tim });
    pageRecipe(ma);
  }));
  const dungHet = $app.querySelector("[data-dung]");
  if (dungHet) dungHet.onclick = () => { for (const c of chinhCua(d).map(trongTu)) if (c) delete tuLanh()[c]; saveTuLanh(); pageRecipe(ma); };
  $app.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { S.tabMon = b.dataset.tab; pageRecipe(ma); }));
  $app.querySelectorAll("[data-nau-bua]").forEach((b) => (b.onclick = () => { duaVaoBua(ma, b.dataset.nauBua, 0); location.hash = "#/"; }));
  if (tab !== "nl" || !rows.length) return;
  const set = (v) => { S.servings[ma] = Math.min(20, Math.max(1, v)); pageRecipe(ma); };
  document.getElementById("minus").onclick = () => set(n - 1);
  document.getElementById("plus").onclick = () => set(n + 1);
}

// ---------- Chế độ nấu: từng bước, chữ to, giữ màn hình sáng ----------
let wakeLock = null;
async function giuManHinh(bat) {
  try {
    if (bat && !wakeLock && navigator.wakeLock) wakeLock = await navigator.wakeLock.request("screen");
    if (!bat && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; /* trình duyệt không hỗ trợ: bỏ qua */ }
}

function pageCook(ma, i) {
  const d = S.ranked.find((x) => x.ma_mon === ma);
  const list = d ? steps(d) : [];
  if (!list.length) { location.hash = `#/mon/${ma}`; return; }
  i = Math.min(list.length - 1, Math.max(0, i || 0));
  const cuoi = i === list.length - 1;
  document.body.classList.add("cook");
  giuManHinh(true);
  $app.innerHTML = `
    <div class="cook-top"><a href="#/mon/${ma}">✕ Thoát</a><span>${esc(d.ten_mon)}</span></div>
    <div class="prog">${list.map((_, j) => `<i class="${j <= i ? "on" : ""}"></i>`).join("")}</div>
    <p class="cook-n">Bước ${i + 1}/${list.length}</p>
    <p class="cook-step">${esc(list[i])}</p>
    <div class="cook-nav">
      ${i ? `<a class="btn" href="#/nau/${ma}/${i}">‹ Trước</a>` : "<span></span>"}
      <a class="btn on" href="${cuoi ? `#/mon/${ma}/xong` : `#/nau/${ma}/${i + 2}`}">${cuoi ? "Xong 🎉" : "Tiếp ›"}</a>
    </div>`;
  thayLichSu();
}
// Chế độ nấu không thêm mục lịch sử: chuyển bước, Thoát, Xong đều thay mục hiện tại, để "Quay lại" ở trang món
// về đúng trang trước đó thay vì lùi qua từng bước nấu.
function thayLichSu() {
  $app.querySelectorAll('a[href^="#/"]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); location.replace(a.getAttribute("href")); }));
}

// ---------- Mùa vụ theo tháng ----------
const NHOM_LOC = { all: "Tất cả", hs: "Hải sản", rau: "Rau củ", trai: "Trái cây", thit: "Thịt, trứng", khac: "Khác" };
const nhomLoc = (n) => /hải sản|thủy sản/.test(n.nhom) ? "hs" : n.nhom === "rau củ" ? "rau" : n.nhom === "trái cây" ? "trai"
  : /thịt|trứng|đậu/.test(n.nhom) ? "thit" : "khac";
// Món dùng nguyên liệu này làm nguyên liệu chính.
const monDung = (ma) => S.ranked.filter((d) => String(d.nguyen_lieu_chinh || "").split("|").some((c) => c === ma || S.ing[c]?.cha === ma));

function pageCalendar(mo) {
  if (mo) { S.calOpen = mo; S.calMonth = month(); S.calNhom = "all"; }
  const m = S.calMonth || month(), loc = S.calNhom || "all";
  const sau = [m % 12, (m + 1) % 12]; // chỉ số 2 tháng tới
  const ds = S.data.nguyen_lieu.filter((n) => !n.cha && (loc === "all" || nhomLoc(n) === loc)); // nhánh (ba chỉ, sườn...) cùng lịch với cha
  const ro = ds.filter((n) => n.thang[m - 1] === 2);
  const sap = ds.filter((n) => n.thang[m - 1] < 2 && sau.some((j) => n.thang[j] === 2));
  const traiMua = ds.filter((n) => n.thang[m - 1] === 0 && !sap.includes(n));
  const coHang = ds.filter((n) => n.thang[m - 1] === 1 && !sap.includes(n));
  const item = (n) => {
    const mon = monDung(n.ma).slice(0, 6);
    return `<details class="ni" id="nl-${n.ma}" ${S.calOpen === n.ma ? "open" : ""}>
      <summary><span class="nn">${esc(n.ten)}${n.vung && n.vung !== "chung" ? `<small>${esc(n.vung)}</small>` : ""}</span>${thangBar(n.thang, m)}</summary>
      <div class="nd">${n.ghi_chu ? `<p>${esc(n.ghi_chu)}</p>` : ""}${bqDl(n.ma)}
        <p class="src">Mua ở: ${esc(n.noi_mua || "chợ")} · tin cậy ${esc(n.tin_cay || "–")}${n.nguon ? ` · nguồn: ${String(n.nguon).split("|")
          .map((u, i) => `<a href="${esc(u.trim())}" target="_blank" rel="noopener">${i + 1}</a>`).join(", ")}` : ""}</p>
        ${mon.length ? `<div class="hs wrap">${mon.map((d) => `<a class="chip" href="#/mon/${d.ma_mon}">${esc(d.ten_mon)}</a>`).join("")}</div>` : ""}</div>
    </details>`;
  };
  const nhomBox = (title, list, note, mo2) => list.length ? `<details class="ss" ${mo2 ? "open" : ""}>
    <summary><b>${title}</b><span class="src">${note || list.length + " loại"}</span></summary>${list.map(item).join("")}</details>` : "";
  $app.innerHTML = `
    <h1 class="ptitle">Mùa vụ<small>Phan Rang & vùng lân cận</small></h1>
    <div class="months">${Array.from({ length: 12 }, (_, i) => `<button data-m="${i + 1}" class="${i + 1 === m ? "on" : ""}">T${i + 1}</button>`).join("")}</div>
    <div class="filt">${Object.entries(NHOM_LOC).map(([k, t]) => `<button data-n="${k}" class="${k === loc ? "on" : ""}">${t}</button>`).join("")}</div>
    ${nhomBox("🔥 Đang rộ", ro, "", true) || `<div class="box muted">Tháng ${m} chưa có loại nào rộ trong nhóm này.</div>`}
    ${nhomBox("⏳ Sắp vào mùa", sap, `tháng ${sau[0] + 1}–${sau[1] + 1}`, true)}
    ${nhomBox("✓ Có hàng", coHang, "", coHang.some((n) => n.ma === S.calOpen))}
    ${nhomBox("✕ Trái mùa – nên tránh", traiMua, "", traiMua.some((n) => n.ma === S.calOpen))}
    <p class="note">Chạm vào nguyên liệu để xem cách chọn, cách cất, nguồn và món nấu được.</p>`;
  $app.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { S.calMonth = Number(b.dataset.m); pageCalendar(); }));
  $app.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { S.calNhom = b.dataset.n; pageCalendar(); }));
  $app.querySelector(".months .on")?.scrollIntoView({ inline: "center", block: "nearest" });
  if (mo) document.getElementById("nl-" + mo)?.scrollIntoView({ block: "center" });
}

// ---------- Tất cả món ----------
const VAI_LOC = ["all", "yt", "da_nau", "dot", "man", "rau", "canh", "lau", "nuong", "mot_to", "trang_mieng", "do_uong"];
const TEN_LOC = { all: "Tất cả", yt: "♥ Yêu thích", da_nau: "✓ Đã nấu", dot: "🆕 Đợt duyệt" };
// Món thêm theo đợt chủ nhà duyệt (nhãn nguon_loai mnmn_duyet_1...) – lọc lại cả đợt khi cần.
const laDotDuyet = (d) => /^mnmn_duyet/.test(S.nhan[d.ma_mon]?.nguon_loai || "");
const hopLoc = (d, v) => v === "all" || (v === "yt" ? dgMon(d.ma_mon).tim || dgMon(d.ma_mon).y === 1
  : v === "da_nau" ? (dgMon(d.ma_mon).nau || []).length > 0 : v === "dot" ? laDotDuyet(d) : vaiOf(d) === v);
function pageAll() {
  $app.innerHTML = `<h1 class="ptitle">Món ăn<small id="dem-mon"></small></h1>
    <a class="nhac" href="#/duyet-mon"><span class="ic">📚</span><span class="tx"><b>Duyệt thêm món</b><span class="meta">Chọn món muốn thêm từ danh mục Món Ngon Mỗi Ngày</span></span><span class="chev">›</span></a>
    <input id="q" class="search" type="search" placeholder="Tìm món – gõ không dấu được (ca thu, canh chua)" value="${esc(S.query)}">
    <div class="filt">${VAI_LOC.map((v) => `<button data-v="${v}" class="${v === (S.vaiLoc || "all") ? "on" : ""}">${TEN_LOC[v] || VAI_NGAN[v]}</button>`).join("")}</div>
    <div id="all-list"></div>`;
  const q = document.getElementById("q");
  q.oninput = () => { S.query = q.value; renderAll(); };
  $app.querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => { S.vaiLoc = b.dataset.v; pageAll(); }));
  renderAll();
}

function renderAll() {
  const words = plain(S.query).split(/\s+/).filter(Boolean), v = S.vaiLoc || "all";
  const list = S.ranked.filter((d) => hopLoc(d, v) && words.every((w) => plain(d.ten_mon).includes(w)));
  document.getElementById("dem-mon").textContent = words.length || v !== "all"
    ? `${list.length} / ${S.ranked.length} món${words.length ? ` khớp "${S.query.trim()}"` : ""} · sắp theo điểm hôm nay`
    : `${S.ranked.length} món · sắp theo điểm hôm nay`;
  document.getElementById("all-list").innerHTML = list.length ? `<div class="list">${list.map((d) => `
    <a class="row-link li" href="#/mon/${d.ma_mon}">${thumb(d)}
      <span class="tx"><b>${esc(d.ten_mon)}</b><span class="meta">${VAI_NGAN[vaiOf(d)] || ""}${d.thoi_gian_phut ? ` · ${d.thoi_gian_phut}′` : ""}${d.season === 2 ? ' · <span class="peak">Đang rộ</span>' : d.season === 0 ? " · trái mùa" : ""}</span></span>
      <span class="score ${d.score < 0 ? "neg" : ""}">${d.score > 0 ? "+" : ""}${d.score}</span></a>`).join("")}</div>` : `<p class="muted">${v === "yt" ? "Chưa có món yêu thích – bấm ♡ hoặc 👍 trên trang món." : v === "da_nau" ? "Chưa ghi món nào đã nấu." : "Không thấy món nào."}</p>`;
  if (!list.length && words.length) document.getElementById("all-list").innerHTML +=
    `<a class="nhac" href="#/duyet-mon?q=${encodeURIComponent(S.query.trim())}"><span class="ic">🔎</span><span class="tx"><b>Tìm "${esc(S.query.trim())}" trên Món Ngon Mỗi Ngày</b><span class="meta">Chọn món để thêm vào app</span></span><span class="chev">›</span></a>`;
}

// ---------- Tủ lạnh: có gì trong tủ -> nấu được món gì ----------
const TL_KEY = "cachef.tulanh";
const TL_BO = new Set([...NL_CHUNG, "gao_nep", "dau_hat"]); // gia vị, đồ khô dùng chung: coi như luôn có
// Tủ lạnh: { mã nguyên liệu: { n: ngày cho vào, da: 1 nếu để ngăn đá } }. Bản cũ lưu mảng mã – đổi sang dạng mới, coi như cho vào hôm nay.
function tuLanh() {
  if (!S.tuLanh) {
    let v;
    try { v = JSON.parse(localStorage.getItem(TL_KEY) || "{}"); } catch { v = {}; }
    if (Array.isArray(v)) v = Object.fromEntries(v.map((ma) => [ma, { n: dayStr(0) }]));
    S.tuLanh = v && typeof v === "object" ? v : {};
  }
  return S.tuLanh;
}
function saveTuLanh() {
  try { ghiLS(TL_KEY, S.tuLanh); } catch { /* chặn lưu: chỉ giữ trong phiên */ }
  S.ranked = rankDishes(0); S.rankedTomorrow = rankDishes(1);
}
// Hạn dùng theo bí quyết bảo quản: de = số ngày đã để, con = số ngày còn ngon (âm là quá hạn).
function hanTL(ma) {
  const x = tuLanh()[ma];
  if (!x) return null;
  const bq = S.bq[ma] || {}, han = x.da ? Number(bq.da) || 30 : Number(bq.mat) || 3;
  const de = Math.max(0, Math.round((Date.parse(dayStr(0)) - Date.parse(x.n)) / 864e5)) || 0;
  return { de, con: han - de, da: !!x.da, hopDa: Number(bq.da) > 0 };
}
// Tủ có nguyên liệu c chưa – trả về mã đang ghi trong tủ: đúng mã; mã cha ghi chung (tủ ghi "Thịt heo" thì món cần
// ba chỉ cũng tính là có); hoặc c là mã cha (món ghi chung "thịt heo") và tủ có nhánh mặc định của nó (nạc, nạc vai, ba chỉ).
// Đồ ngăn mát đã quá hạn không tính là có: không gợi ý món theo nó (an toàn thực phẩm), đi chợ sẽ mua mới.
function trongTu(c) {
  const tl = tuLanh(), co = (k) => tl[k] && !quaHan(k);
  if (co(c)) return c;
  const cha = S.ing[c]?.cha;
  if (cha && co(cha) && S.ing[cha]?.nhom === S.ing[c].nhom) return cha; // tủ ghi "Nấm trồng" không tính là có nấm hương khô
  return Object.keys(tl).find((k) => co(k) && S.ing[k]?.cha === c && String(S.ing[k].mac_dinh) === "1") ||
    Object.keys(tl).find((k) => co(k) && String(S.ing[k]?.bao_gom || "").split("|").includes(c)) || ""; // gà nguyên con có cánh, ức, chân cổ
}
const quaHan = (ma) => { const h = hanTL(ma); return !!h && !h.da && h.con < 0; };
const canDungSom = (ma) => { const h = hanTL(ma); return !!h && !h.da && h.con >= 0 && h.con <= 1; };
// Mã nguyên liệu chính của món (bỏ gia vị, đồ dùng chung).
// Món măng (tên có "măng", trừ măng tây/cụt; công thức không dùng măng khô hay măng chua) tính là cần măng tươi (mã mang_rung):
// bài gốc ghi măng tươi, măng luộc, măng le… nhưng chưa gắn mã.
const laMonMang = (d) => /(^|\s)măng(?! (tây|cụt))/i.test(d.ten_mon) &&
  !(S.ingByDish[d.ma_mon] || []).some((r) => r.ma_nguyen_lieu === "mang_chua" || /măng (khô|chua)/i.test(r.ten_hien_thi || ""));
const chinhCua = (d) => [...new Set([...String(d.nguyen_lieu_chinh || "").split("|"), ...(laMonMang(d) ? ["mang_rung"] : [])]
  .filter((c) => c && S.ing[c] && !TL_BO.has(c)))];

// Bí quyết chọn và bảo quản một nguyên liệu, dạng mở/thu.
function bqBox(ma, mo = false) {
  const bq = S.bq[ma], n = S.ing[ma];
  if (!bq || !n) return "";
  return `<details class="bq-d" ${mo ? "open" : ""}><summary>${esc(n.ten)}</summary>${bqDl(ma)}</details>`;
}
function bqDl(ma) {
  const bq = S.bq[ma];
  return bq ? `<dl class="bq-dl"><dt>Chọn</dt><dd>${esc(bq.chon)}</dd>${bq.tranh ? `<dt>Tránh</dt><dd>${esc(bq.tranh)}</dd>` : ""}
    <dt>Cất</dt><dd>${esc(bq.bao_quan)}</dd></dl>` : "";
}
const hanChu = (h) => h.con < 0 ? `<span class="minus">quá ${-h.con} ngày – xem lại trước khi dùng</span>`
  : h.con === 0 ? `<span class="minus">nên dùng hôm nay</span>` : h.con === 1 ? `<span class="hot">nên dùng trước mai</span>`
  : h.con > 60 ? "còn để lâu" : `còn ~${h.con} ngày`;

function pageFridge() {
  const tl = tuLanh(), loc = S.tlNhom || "all", q = plain(S.tlQuery || "");
  const co = Object.keys(tl).filter((c) => S.ing[c]).sort((a, b) => hanTL(a).con - hanTL(b).con);
  // Ghi được mọi nguyên liệu có trong món (kể cả gia vị như sả, gừng, hành tây – để Đi chợ biết đã có).
  const dung = new Set(S.data.mon_nguyen_lieu.flatMap((r) => String(r.ma_nguyen_lieu || "").split("|")).filter((c) => S.ing[c]));
  const nlLoc = (q) => S.data.nguyen_lieu.filter((n) => !tl[n.ma] && dung.has(n.ma) && (loc === "all" || nhomLoc(n) === loc) && (!q || plain(n.ten).includes(q)))
    .sort((a, b) => a.ten.localeCompare(b.ten, "vi"));
  // Món dùng đồ trong tủ, đã sắp theo điểm hôm nay (đồ sắp quá hạn được cộng điểm nên lên trước).
  const mon = S.ranked.filter((d) => ["man", "rau", "canh", "lau", "nuong", "mot_to"].includes(vaiOf(d)))
    .map((d) => ({ d, c: chinhCua(d) })).filter((x) => x.c.length && x.c.some(trongTu))
    .map((x) => ({ ...x, thieu: x.c.filter((c) => !trongTu(c)) }));
  const du = mon.filter((x) => !x.thieu.length).slice(0, 12), gan = mon.filter((x) => x.thieu.length === 1).slice(0, 8);
  const nutBua = (d) => {
    const o = trongBua(d.ma_mon);
    if (/nay/.test(o)) return `<span class="pill">${o}</span>`;
    const v = vaiOf(d);
    if (!["man", "rau", "canh", "lau", "nuong"].includes(v)) return "";
    return `<span class="add">${MOT_NOI.includes(v) ? "" : `<button data-add="trua" data-ma="${d.ma_mon}" aria-label="Đưa ${esc(d.ten_mon)} vào bữa trưa nay">＋Trưa</button>`}<button data-add="toi" data-ma="${d.ma_mon}" aria-label="Đưa ${esc(d.ten_mon)} vào bữa tối nay">＋Tối</button></span>`;
  };
  const monRow = (x) => `<div class="li tl-mon"><a class="row-link" href="#/mon/${x.d.ma_mon}">${thumb(x.d)}
    <span class="tx"><b>${esc(x.d.ten_mon)}</b><span class="meta">${x.thieu.length ? `thiếu ${esc(x.thieu.map((c) => S.ing[c].ten).join(", "))}`
      : `${VAI_NGAN[vaiOf(x.d)]}${x.d.thoi_gian_phut ? ` · ${x.d.thoi_gian_phut}′` : ""}${x.c.some((c) => canDungSom(trongTu(c))) ? ' · <span class="hot">dùng đồ sắp hết hạn</span>' : ""}`}</span></span></a>
    ${x.thieu.length ? "" : nutBua(x.d)}</div>`;
  const itemRow = (c) => {
    const h = hanTL(c), n = S.ing[c];
    return `<div class="tli ${h.con <= 1 && !h.da ? "gap" : ""}">
      <details><summary><b>${esc(n.ten)}</b><span class="meta">${h.da ? "❄ ngăn đá" : "ngăn mát"} · ${h.de ? `để ${h.de} ngày` : "mới cho vào"} · ${hanChu(h)}</span></summary>
        ${S.bq[c] ? `<p class="bq-t">${esc(S.bq[c].bao_quan)}${h.da && !h.hopDa ? " <b>Loại này không hợp để ngăn đá.</b>" : ""}</p>` : ""}</details>
      <button class="ngan ${h.da ? "on" : ""}" data-da="${c}" aria-pressed="${h.da}" title="${h.da ? "Chuyển xuống ngăn mát" : "Chuyển lên ngăn đá"}">❄</button>
      <button class="bo" data-bo="${c}" aria-label="Bỏ ${esc(n.ten)} khỏi tủ">✕</button></div>`;
  };
  const chip = (n) => `<button class="chip" data-nl="${n.ma}">＋ ${esc(n.ten)}</button>`;
  $app.innerHTML = `
    <h1 class="ptitle">Tủ lạnh<small>Ghi thứ đang có – Cá Chef ưu tiên món dùng đồ trong tủ, nhắc thứ cần dùng sớm</small></h1>
    ${thawBox()}
    ${co.length ? `<div class="tl-head"><b>Trong tủ có (${co.length})</b><button class="link" id="xoa">Xóa hết</button></div>
      <div class="tl-list">${co.map(itemRow).join("")}</div>
      <h4>Nấu được ngay (${du.length})</h4>${du.length ? `<div class="list">${du.map(monRow).join("")}</div>` : '<p class="muted">Chưa đủ nguyên liệu chính cho món nào.</p>'}
      ${gan.length ? `<h4>Thiếu 1 thứ</h4><div class="list">${gan.map(monRow).join("")}</div>` : ""}`
      : '<p class="note">Chạm vào nguyên liệu bên dưới để ghi là đang có trong tủ. Cá Chef sẽ gợi ý món nấu được, ưu tiên đồ trong tủ khi ghép bữa và nhắc thứ cần dùng sớm.</p>'}
    <h4>${co.length ? "Thêm nguyên liệu" : "Trong tủ có gì?"}</h4>
    <input id="tlq" class="search" type="search" placeholder="Tìm nguyên liệu (ca, tom, bi…)" value="${esc(S.tlQuery || "")}">
    <div class="filt">${Object.entries(NHOM_LOC).map(([k, t]) => `<button data-n="${k}" class="${k === loc ? "on" : ""}">${t}</button>`).join("")}</div>
    <div class="hs wrap tl" id="tl-nl"></div>`;
  // Gõ tìm chỉ vẽ lại danh sách nguyên liệu, không vẽ lại cả trang (vẽ lại ô nhập làm vỡ chữ đang ghép của bộ gõ tiếng Việt).
  const veNl = (q) => {
    const kq = document.getElementById("tl-nl");
    // Gõ tìm: thứ đã có trong tủ vẫn hiện, ghi rõ "đã có trong tủ" (không thì tưởng app thiếu nguyên liệu).
    const daCo = q ? Object.keys(tl).filter((c) => S.ing[c] && plain(S.ing[c].ten).includes(q))
      .map((c) => `<span class="chip co-tu">✓ ${esc(S.ing[c].ten)} · đã có trong tủ${tl[c].n ? ` từ ${tl[c].n.slice(8, 10)}/${tl[c].n.slice(5, 7)}` : ""}</span>`) : [];
    kq.innerHTML = daCo.join("") + nlLoc(q).map(chip).join("") || '<span class="muted">Không thấy nguyên liệu.</span>';
    kq.querySelectorAll("[data-nl]").forEach((b) => (b.onclick = () => { tl[b.dataset.nl] = { n: dayStr(0) }; saveTuLanh(); pageFridge(); }));
  };
  veNl(q);
  $app.querySelectorAll("[data-bo]").forEach((b) => (b.onclick = () => { delete tl[b.dataset.bo]; saveTuLanh(); pageFridge(); }));
  $app.querySelectorAll("[data-da]").forEach((b) => (b.onclick = () => {
    const x = tl[b.dataset.da];
    if (x.da) delete x.da; else x.da = 1;
    saveTuLanh(); pageFridge();
  }));
  $app.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => { duaVaoBua(b.dataset.ma, b.dataset.add); location.hash = "#/"; }));
  $app.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { S.tlNhom = b.dataset.n; pageFridge(); }));
  const ip = document.getElementById("tlq");
  ip.oninput = () => { S.tlQuery = ip.value; veNl(plain(ip.value)); };
  const x = document.getElementById("xoa"); if (x) x.onclick = () => { if (!confirm("Xóa hết đồ trong tủ?")) return; for (const k of Object.keys(tl)) delete tl[k]; saveTuLanh(); pageFridge(); };
}

// ---------- Đi chợ: thực đơn 1–2 ngày + giỏ mua dư cho mấy ngày sau, mua xong cất vào tủ ----------
// Không khóa thực đơn cả tuần: chỉ hôm nay/ngày mai có món cụ thể, phần còn lại mua theo giỏ (đạm, rau củ) hợp thời tiết
// mấy ngày tới; cất vào tủ rồi những ngày sau Cá Chef gợi ý món theo đồ trong tủ.
// Cài đặt và đồ đã tick: { tu: 0 hôm nay | 1 ngày mai, n: mua cho mấy ngày, mua: { ngày đi chợ: [khóa đã mua] } }.
const DC_KEY = "cachef.di_cho";
const DC_SO_NGAY = [3, 4, 5];
function dcCaiDat() {
  if (!S.dc) {
    let v = {};
    try { v = JSON.parse(localStorage.getItem(DC_KEY) || "{}") || {}; } catch { /* chặn lưu */ }
    S.dc = { tu: v.tu === 0 ? 0 : 1, n: DC_SO_NGAY.includes(v.n) ? v.n : 4, mua: v.mua && typeof v.mua === "object" ? v.mua : {} };
  }
  return S.dc;
}
function saveDc() {
  const dc = dcCaiDat();
  for (const d of Object.keys(dc.mua)) if (d < dayStr(0)) delete dc.mua[d];
  try { ghiLS(DC_KEY, dc); } catch { /* chặn lưu: chỉ giữ trong phiên */ }
}
const daMua = () => { const dc = dcCaiDat(); return new Set(dc.mua[dayStr(dc.tu)] || []); };

const TUOI = /thịt|hải sản|thủy sản/;
const laDam = (c) => TUOI.test(S.ing[c]?.nhom || "") || ["trung", "dau_phu"].includes(c);
// Tủ sắp hết đồ: đã dùng tủ lạnh mà chỉ còn ≤ 1 thứ đạm (thịt, cá, trứng, đậu) chưa quá hạn. Chưa dùng tủ thì không nhắc.
function tuSapHet() {
  let daDung = Object.keys(tuLanh()).length > 0;
  try { daDung = daDung || localStorage.getItem(TL_KEY) !== null; } catch { /* chặn lưu */ }
  if (!daDung) return null;
  const con = Object.keys(tuLanh()).filter((c) => S.ing[c] && laDam(c) && hanTL(c).con >= 0);
  return con.length <= 1 ? con : null;
}
function nhacDiCho() {
  const het = tuSapHet(), dc = dcCaiDat();
  if (het) return `<a class="nhac tl-nhac" href="#/di-cho"><span class="ic">🛒</span><span class="tx"><b>Tủ sắp hết đồ – nên đi chợ</b>
    <span class="meta">${het.length ? `Còn ${esc(S.ing[het[0]].ten)}` : "Không còn thịt, cá, trứng"} · chạm để xem nên mua gì</span></span><span class="chev">›</span></a>`;
  return `<a class="nhac" href="#/di-cho"><span class="ic">🛒</span><span class="tx"><b>Đi chợ ${dc.tu ? "ngày mai" : "hôm nay"}</b>
    <span class="meta">Đồ cho bữa ${dc.tu ? "ngày mai" : "hôm nay, ngày mai"} + giỏ mua dư cho ${dc.n} ngày</span></span><span class="chev">›</span></a>`;
}

// Gộp nguyên liệu (trừ gia vị, nước dùng tự nấu) của các bữa đã gợi ý.
const DC_NHOM = [["Thịt", (n) => n === "thịt"], ["Cá, hải sản", (n) => /hải sản|thủy sản/.test(n)], ["Rau củ", (n) => n === "rau củ"],
  ["Trái cây", (n) => n === "trái cây"], ["Trứng, đậu, đồ khô, khác", () => true]];
const nhomDc = (n) => DC_NHOM.findIndex(([, ok]) => ok(n));
const BO_QUA_MUA = /^nước( (dùng|lọc|sôi|ấm|hầm|luộc)( |$).*)?$/i; // nước dùng, nước luộc... tự nấu, không mua
function nlBua(ngay) {
  const items = new Map();
  for (const i of ngay) {
    const m = S.meals[i];
    for (const d of mealDishes(m)) {
      const f = soNguoiMon(m, d.ma_mon) / (Number(d.khau_phan_goc) || 4);
      for (const r of S.ingByDish[d.ma_mon] || []) {
        if (r.vai_tro === "gia_vi" || BO_QUA_MUA.test(String(r.ten_hien_thi).trim())) continue;
        const c = String(r.ma_nguyen_lieu || "").split("|").filter((x) => S.ing[x])[0] || "";
        const key = c || "t:" + plain(r.ten_hien_thi);
        let it = items.get(key);
        if (!it) items.set(key, (it = { key, c, ten: c ? S.ing[c].ten : r.ten_hien_thi, nhom: c ? S.ing[c].nhom : "khác", dung: [] }));
        const q = Number(r.so_luong), co = r.so_luong !== "" && r.so_luong != null && !isNaN(q);
        const ff = r.kieu_tinh === "theo_noi" ? 1 + (f - 1) * 0.6 : f;
        it.dung.push({ i, mon: d.ten_mon, ten: r.ten_hien_thi, q: co ? q * ff : null, dv: r.don_vi || "", qty: scaleQty(r, f) });
      }
    }
  }
  return [...items.values()].map((it) => ({ ...it, coTu: it.c && trongTu(it.c) }))
    .sort((a, b) => nhomDc(a.nhom) - nhomDc(b.nhom) || a.ten.localeCompare(b.ten, "vi"));
}
// Giá GO! của nguyên liệu (nhánh dùng giá mã cha khi cùng nhóm – nấm khô không lấy giá nấm tươi) kèm quy cách gói
// tách từ tên sản phẩm ("Tôm thẻ 31-40 Minh Phú 300g" -> 300g; "Cà rốt 800g-1kg" -> ~900 g) để ước tính tiền theo lượng cần mua.
function giaGo(c) {
  const n = S.ing[c];
  if (!n) return null;
  const p = S.prices[c] || (n.cha && S.ing[n.cha]?.nhom === n.nhom ? S.prices[n.cha] : null);
  if (!p) return null;
  const ten = String(p.san_pham_go || ""), ms = [...ten.matchAll(/(\d+(?:[.,]\d+)?)(?:\s*-\s*(\d+(?:[.,]\d+)?))?\s*(kg|g)(?![a-zà-ỹ])/gi)];
  if (!ms.length) return { ...p, goi: "", gam: 0 };
  const so = (x, u) => parseFloat(x.replace(",", ".")) * (u.toLowerCase() === "kg" ? 1000 : 1);
  const vals = ms.flatMap((m) => [so(m[1], m[3]), ...(m[2] ? [so(m[2], m[3])] : [])]);
  const z = ms[ms.length - 1], goi = ten.slice(ms[0].index, z.index + z[0].length).replace(/\s+/g, "").replace(/kg/gi, "kg");
  return { ...p, goi: goi.length <= 14 ? goi : ms[0][0].replace(/\s+/g, ""), gam: vals.reduce((a, b) => a + b, 0) / vals.length };
}
const vnd = (v) => `${Math.round(v).toLocaleString("vi-VN")}đ`;
// "GO! 139.000đ/300g", có lượng cần (gam) thì thêm "≈ 93.000đ".
const giaChu = (g, can = 0) => `GO! ${vnd(g.gia_vnd)}${g.goi ? "/" + g.goi : ""}${can && g.gam ? ` · ≈ ${vnd(Math.round(g.gia_vnd * can / g.gam / 1000) * 1000)}` : ""}`;
// Tổng lượng theo gam (chỉ khi mọi dòng ghi g/kg), không thì 0.
const soGam = (dung) => dung.every((u) => u.q !== null && ["g", "kg"].includes(u.dv)) ? dung.reduce((a, u) => a + u.q * (u.dv === "kg" ? 1000 : 1), 0) : 0;
// Cộng số lượng cùng đơn vị: "1,2 kg · 2 bó"; dòng không ghi số thì "vừa đủ".
function tongSo(dung) {
  const t = new Map();
  let vd = false;
  for (const u of dung) if (u.q === null) vd = true; else t.set(u.dv, (t.get(u.dv) || 0) + u.q);
  const p = [...t].map(([dv, v]) => scaleQty({ so_luong: v, don_vi: dv, kieu_tinh: "theo_nguoi" }, 1));
  return [...p, vd && !p.length ? "vừa đủ" : ""].filter(Boolean).join(" · ");
}
const THU_SO = { "Hai": 2, "Ba": 3, "Tư": 4, "Năm": 5, "Sáu": 6, "Bảy": 7 };
const thuGon = (i) => { const t = ngayVN(i).split(",")[0]; return t === "Chủ nhật" ? "CN" : "T" + THU_SO[t.replace("Thứ ", "")]; };

// Trời mấy ngày tới (theo dự báo): ngày mưa, ngày nắng gắt.
function troiNgay(i) {
  const d = S.weather?.daily;
  if (!d || d.time.length <= i) return null;
  return { mua: d.precipitation_sum[i] >= 3 || d.precipitation_probability_max[i] >= 60, nong: d.temperature_2m_max[i] >= 34 || d.uv_index_max[i] >= 10 };
}
const MUA_MUA = [9, 10, 11, 12]; // Ninh Thuận: mùa mưa tháng 9–12
// Họ đạm để giỏ mua đa dạng (gà/vịt chung một họ, tôm/mực/cua/nghêu chung họ hải sản).
const HO_DAM = { ga: "Gà, vịt", heo: "Thịt heo", bo: "Thịt bò", ca: "Cá", tom: "Hải sản", muc: "Hải sản", cua: "Hải sản", so_oc: "Hải sản",
  trung: "Trứng, đậu", dau_phu: "Trứng, đậu", ech: "Ếch, lươn", luon: "Ếch, lươn", de: "Dê, cừu", cuu: "Dê, cừu" };
const hoDam = (c) => HO_DAM[NL_MA[c] || (c.startsWith("ca_") ? "ca" : c)] || "";
const LUONG = { ga_nguyen_con: "1 con (1,2–1,5 kg)", ga_ta: "1 con (1,2–1,5 kg)", vit: "½ con", ngan: "½ con", trung: "10 quả", dau_phu: "4 bìa" };
const luongGio = (c) => LUONG[c] || (hoDam(c) === "Gà, vịt" ? "500–700 g" : hoDam(c) === "Thịt bò" ? "400–500 g" : hoDam(c) ? "500–700 g"
  : S.ing[c]?.nhom === "trái cây" ? "1–2 kg" : deDuoc(c).mat <= 3 ? "1–2 bó / 500 g" : "~1 kg");
function deDuoc(c) {
  const bq = S.bq[c] || S.bq[S.ing[c]?.cha] || {}, nhom = S.ing[c]?.nhom || "";
  return { mat: Number(bq.mat) || (TUOI.test(nhom) ? 1 : nhom === "rau củ" ? 3 : 7) };
}
// Giỏ mua dư cho các ngày chưa có thực đơn: cộng điểm các món hợp từng ngày đó (thời tiết, mùa, chưa ăn gần đây) theo nguyên liệu chính,
// lấy nguyên liệu điểm cao, mỗi họ đạm một thứ; bỏ đồ đã có trong tủ và đồ đã mua cho bữa 1–2 ngày.
// Chấm điểm ngày i cho giỏ mua, nhớ lại giữa các lần vẽ trang Đi chợ (tick một món không phải chấm lại cả danh sách);
// tính lại khi đổi ngày, đổi tủ lạnh, lịch sử ăn, thời tiết hay dữ liệu.
const _rankNho = {};
function rankNho(i) {
  const khoa = [today(), S.ver, S.weather?.daily?.time?.[0], docLS1(HISTORY_KEY), JSON.stringify(tuLanh()), JSON.stringify(S.dg || {}), docLS1(NL_MUA_KEY), S.meals[0] ? mealDishes(S.meals[0]).map((d) => d.ma_mon) : ""].join("|");
  if (_rankNho[i]?.khoa !== khoa) _rankNho[i] = { khoa, r: rankDishes(i) };
  return _rankNho[i].r;
}
function gioMua(tu, k, n, daCo) {
  const dem = new Map();
  for (let i = tu + k; i < tu + n; i++) {
    const r = rankNho(i).filter((d) => d.score > -3 && ["man", "canh", "rau", "lau", "nuong"].includes(vaiOf(d))).slice(0, 50);
    for (const d of r) for (let c of chinhCua(d)) {
      if (c === "ga_ta" || S.ing[c]?.cha === "ga_ta") c = "ga_nguyen_con"; // gà mua nguyên con, chặt ra cánh, ức, chân cổ
      if (!S.ing[c]) continue;
      const x = dem.get(c) || { c, w: 0, mon: [] };
      x.w += Math.max(0.5, d.score + 3);
      if (!x.mon.includes(d.ten_mon)) x.mon.push(d.ten_mon);
      dem.set(c, x);
    }
  }
  const ds = [...dem.values()].filter((x) => !trongTu(x.c) && !daCo.has(x.c)).sort((a, b) => b.w - a.w);
  const soDam = Math.min(3, Math.max(2, n - k)), dam = [], ho = new Set();
  for (const x of ds.filter((x) => laDam(x.c))) {
    const h = hoDam(x.c) || x.c;
    if (ho.has(h)) continue;
    ho.add(h); dam.push(x);
    if (dam.length >= soDam) break;
  }
  // Gà, vịt cùng được điểm cao thì để người mua chọn: "Gà hoặc vịt".
  const ga = dam.find((x) => hoDam(x.c) === "Gà, vịt"), vit = ga && ds.find((x) => x !== ga && hoDam(x.c) === "Gà, vịt" && x.w >= ga.w * 0.4);
  if (vit) ga.hoac = vit;
  const rau = ds.filter((x) => S.ing[x.c].nhom === "rau củ");
  const m = month(tu);
  const trai = S.data.nguyen_lieu.filter((x) => x.nhom === "trái cây" && !x.cha && x.thang[m - 1] === 2 && !trongTu(x.ma) && !daCo.has(x.ma))
    .slice(0, 2).map((x) => ({ c: x.ma, w: 0, mon: [] }));
  return { dam, cu: rau.filter((x) => deDuoc(x.c).mat >= 5).slice(0, 2), la: rau.filter((x) => deDuoc(x.c).mat < 5).slice(0, 1), trai: trai.slice(0, 1) };
}
const tenGio = (x) => x.hoac ? `${S.ing[x.c].ten.split(" /")[0]} hoặc ${S.ing[x.hoac.c].ten.toLowerCase()}` : S.ing[x.c].ten;
function loiKhuyenMua(tu, n, gio) {
  const ngay = Array.from({ length: n }, (_, j) => troiNgay(tu + j)).filter(Boolean);
  const mua = ngay.filter((x) => x.mua).length, nong = ngay.filter((x) => x.nong).length, muaMua = MUA_MUA.includes(month(tu));
  const nen = gio.dam.slice(0, 2).map(tenGio).join(", ").toLowerCase();
  if (mua >= 2 || (!ngay.length && muaMua)) return `🌧 ${ngay.length ? `${mua}/${ngay.length} ngày tới có mưa` : "Đang mùa mưa"}${ngay.length && muaMua ? ", đang mùa mưa" : ""}: hợp món hầm, om, canh nóng.${nen ? ` Nên có ${nen}.` : ""}`;
  if (nong >= 2) return `☀️ Nắng nóng ${nong}/${ngay.length} ngày: hợp món mát – canh chua, rau luộc, cá hấp.${nen ? ` Nên có ${nen}.` : ""}`;
  return `🌤 Mấy ngày tới trời dịu, nấu gì cũng hợp.${nen ? ` Gợi ý: ${nen}.` : ""}`;
}

function pageDiCho() {
  const dc = dcCaiDat(), tu = dc.tu, n = dc.n, ngayMua = dayStr(tu), da = daMua();
  const ngay = tu === 0 ? [0, 1] : [1], k = ngay.length;
  const nl = nlBua(ngay), mua = nl.filter((it) => !it.coTu), coTu = nl.filter((it) => it.coTu);
  const gio = gioMua(tu, k, n, new Set(nl.map((it) => it.c).filter(Boolean)));
  const price = (c, dung) => { const g = giaGo(c); return g
    ? ` · <a class="go" href="${esc(g.url)}" target="_blank" rel="noopener" title="${esc(g.san_pham_go)}">${esc(giaChu(g, dung && soGam(dung)))}</a>` : ""; };
  const ck = (key, ten) => `<button class="dc-ck" data-mua="${esc(key)}" aria-pressed="${da.has(key)}" aria-label="Đã mua ${esc(ten)}">✓</button>`;
  const dongNL = (it, coCk = true) => `<div class="dc-it ${da.has(it.key) ? "on" : ""}">${coCk ? ck(it.key, it.ten) : ""}
    <details><summary><b>${esc(it.ten)}</b><span class="q">${esc(tongSo(it.dung))}</span>
      <span class="meta">${[...new Set(it.dung.map((u) => u.mon))].map(esc).join(", ")}${price(it.c, it.dung)}</span></summary>
      <ul class="dc-ct">${it.dung.map((u) => `<li><span>${thuGon(u.i)} · ${esc(u.mon)}${plain(u.ten) !== plain(it.ten) ? ` <small>(${esc(u.ten)})</small>` : ""}</span>
        <span>${esc(u.qty)}</span></li>`).join("")}</ul></details></div>`;
  const dongGio = (x, ghi) => {
    const key = "g:" + x.c, ten = tenGio(x);
    const ly = [S.ing[x.c].thang[month(tu) - 1] === 2 && '<span class="peak">đang rộ</span>', ghi,
      x.mon.length && `vd: ${x.mon.slice(0, 2).map(esc).join(", ")}`].filter(Boolean).join(" · ");
    return `<div class="dc-it ${da.has(key) ? "on" : ""}">${ck(key, ten)}<div class="dc-g"><b>${esc(ten)}</b><span class="q">${esc(luongGio(x.c))}</span>
      ${ly ? `<span class="meta">${ly}${price(x.c)}</span>` : ""}</div></div>`;
  };
  const nhomHtml = (list) => DC_NHOM.map(([t], gi) => {
    const l = list.filter((it) => nhomDc(it.nhom) === gi);
    return l.length ? `<div class="grp">${t}</div>${l.map((it) => dongNL(it)).join("")}` : "";
  }).join("");
  const menu = ngay.map((i) => {
    const m = S.meals[i], toi = m.toi.filter((d) => !laDu(m, d.ma_mon)), anTiep = m.trua.filter((d) => laDu(m, d.ma_mon));
    const ten = (l) => l.map((d) => `<a href="#/mon/${d.ma_mon}">${esc(d.ten_mon)}</a>`).join(" · ");
    return `<div class="dc-ngay"><div class="dc-nh"><b>${ngayVN(i)}</b><a class="link" href="${i ? "#/ngay-mai" : "#/"}">Đổi món</a></div>
      <p><span class="muted">Trưa</span> ${ten(m.trua)}</p>
      <p><span class="muted">Tối</span> ${anTiep.length ? `<i>${esc(anTiep.map((d) => d.ten_mon).join(", "))} (ăn tiếp)</i>${toi.length ? " · " : ""}` : ""}${ten(toi)}</p></div>`;
  }).join("");
  const conLai = n - k, het = tuSapHet();
  const gioHtml = [[gio.dam, "Đạm", "cất ngăn đá, rã đông trước 1 ngày"], [gio.cu, "Rau củ để được lâu", ""],
    [gio.la, "Rau lá", "ăn trong 2 ngày đầu"], [gio.trai, "Trái cây", ""]]
    .filter(([l]) => l.length).map(([l, t, ghi]) => `<div class="grp">${t}</div>${l.map((x) => dongGio(x, ghi)).join("")}`).join("");
  $app.innerHTML = `
    <h1 class="ptitle">Đi chợ<small>Mua đồ cho bữa ${k === 2 ? "hôm nay, ngày mai" : "ngày mai"} và thêm một giỏ cho mấy ngày sau – về cất vào tủ, Cá Chef gợi ý món theo tủ</small></h1>
    <div class="seg"><a href="#" data-tu="0" class="${tu ? "" : "on"}">Đi hôm nay</a><a href="#" data-tu="1" class="${tu ? "on" : ""}">Đi ngày mai</a></div>
    <div class="filt"><span class="muted">Mua cho</span>${DC_SO_NGAY.map((x) => `<button data-n="${x}" class="${x === n ? "on" : ""}">${x} ngày</button>`).join("")}</div>
    ${het ? `<p class="tip rain">🧊 Tủ sắp hết đồ: ${het.length ? `chỉ còn ${esc(S.ing[het[0]].ten)}` : "không còn thịt, cá, trứng"}.</p>` : ""}
    <p class="tip">${loiKhuyenMua(tu, n, gio)}</p>
    <h4>Bữa ${k === 2 ? "hôm nay, ngày mai" : "ngày mai"}</h4>
    <div class="dc-menu">${menu}</div>
    <div class="tl-head"><b>Mua cho các bữa này (${mua.length})</b>
      ${da.size ? `<button class="link" id="cat">🧊 Cất đồ đã mua vào tủ</button>` : ""}</div>
    <div class="dc-list">${nhomHtml(mua) || '<p class="muted dc-pad">Đồ trong tủ đã đủ.</p>'}</div>
    ${coTu.length ? `<details class="dc-co"><summary>Đã có trong tủ (${coTu.length}) – kiểm tra còn đủ không</summary>
      <div class="dc-list">${coTu.map((it) => dongNL(it, false)).join("")}</div></details>` : ""}
    ${conLai > 0 && gioHtml ? `<h4>Mua dư cho ${conLai} ngày sau</h4>
      <p class="note">Không gò theo món: mua chừng này, cất vào tủ, những ngày sau Cá Chef gợi ý món theo đồ trong tủ.</p>
      <div class="dc-list">${gioHtml}</div>` : ""}
    <p class="note">Số lượng cho 4 người. Gia vị, nước mắm, dầu ăn không ghi – kiểm tra trong bếp.</p>
    ${da.size ? `<button class="cta2" id="cat2">🧊 Cất ${da.size} thứ đã mua vào tủ lạnh</button>` : ""}`;
  $app.querySelectorAll("[data-tu]").forEach((b) => (b.onclick = (e) => { e.preventDefault(); dc.tu = Number(b.dataset.tu); saveDc(); pageDiCho(); }));
  $app.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { dc.n = Number(b.dataset.n); saveDc(); pageDiCho(); }));
  $app.querySelectorAll("[data-mua]").forEach((b) => (b.onclick = () => {
    const key = b.dataset.mua, s = daMua();
    if (s.has(key)) s.delete(key); else s.add(key);
    dc.mua[ngayMua] = [...s]; saveDc(); pageDiCho();
  }));
  // Cất vào tủ: đồ cho bữa 1–2 ngày để ngăn mát; đạm trong giỏ mua dư để ngăn đá.
  const cat = () => {
    const tl = tuLanh(), daCat = [];
    for (const it of nl) if (it.c && da.has(it.key) && !tl[it.c]) { tl[it.c] = { n: dayStr(0) }; daCat.push(it.key); }
    for (const x of [...gio.dam, ...gio.cu, ...gio.la, ...gio.trai]) {
      const key = "g:" + x.c;
      if (!da.has(key)) continue;
      if (!tl[x.c]) tl[x.c] = { n: dayStr(0), ...(laDam(x.c) && TUOI.test(S.ing[x.c].nhom) ? { da: 1 } : {}) };
      daCat.push(key);
    }
    dc.mua[ngayMua] = [...da].filter((x) => !daCat.includes(x)); saveDc();
    saveTuLanh();
    location.hash = "#/tu-lanh";
  };
  for (const id of ["cat", "cat2"]) { const b = document.getElementById(id); if (b) b.onclick = cat; }
}

// ---------- Đồng bộ trong nhà ----------
// Mở link "#/dong-bo?u=<URL Apps Script>&nha=<mã nhà>" (gửi từ máy đã cài) là tự điền sẵn, bấm Bật là xong.
const maNhaMoi = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
const gioPhut = (t) => t ? new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "";
function pageDongBo() {
  const cfg = dbCfg(), q = new URLSearchParams(location.hash.split("?")[1] || "");
  const url = q.get("u") || cfg.url, nha = q.get("nha") || cfg.nha || maNhaMoi(), bat = dbBat();
  const link = `${location.origin}${location.pathname}#/dong-bo?u=${encodeURIComponent(url)}&nha=${encodeURIComponent(nha)}`;
  const cho = Object.keys(cfg.cho).length;
  $app.innerHTML = `
    <h1 class="ptitle">Đồng bộ trong nhà<small>Tủ lạnh, món đã chọn, đánh giá, lịch sử, đi chợ dùng chung giữa các điện thoại – lưu trên Google Sheet Cá Chef</small></h1>
    ${bat ? `<div class="box db-ok"><b>☁ Đang bật</b><br><span class="muted">${DB.loi ? esc(DB.loi) : DB.luc ? `Đồng bộ lúc ${gioPhut(DB.luc)}` : "Chưa đồng bộ lần nào trong phiên này"}${cho ? ` · ${cho} mục chờ gửi` : ""}</span>
        <div class="db-nut"><button class="cta2" id="dbNgay">Đồng bộ ngay</button></div></div>
      <h4>Mời người nhà</h4>
      <p class="note">Gửi link này (Zalo, tin nhắn) cho vợ/chồng, mở bằng điện thoại rồi bấm "Bật đồng bộ". Link có mã nhà – chỉ gửi cho người trong nhà.</p>
      <div class="db-link"><input class="search" id="dbLink" readonly value="${esc(link)}"><button class="cta2" id="dbChep">${navigator.share ? "Gửi link" : "Chép link"}</button></div>
      <p class="note"><button class="link" id="dbTat">Tắt đồng bộ trên máy này</button> (dữ liệu trên máy vẫn giữ)</p>`
    : `<p class="note">${q.get("u") ? "Đã điền sẵn từ link mời – bấm Bật đồng bộ." : `Cài một lần trên Google Sheet (người giữ Sheet làm):
        mở Sheet "Cá Chef" › Tiện ích mở rộng › Apps Script, dán nội dung file <code>scripts/apps_script/dong_bo.gs</code>,
        bấm Triển khai › Tùy chọn triển khai mới › Ứng dụng web, chọn "Thực thi: Tôi" và "Ai có quyền truy cập: Bất kỳ ai",
        rồi chép URL ứng dụng web vào ô dưới.`}</p>
      <label class="db-lb">URL ứng dụng web (Apps Script)<input class="search" id="dbUrl" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(url)}"></label>
      <label class="db-lb">Mã nhà (giống nhau trên mọi máy trong nhà)<input class="search" id="dbNha" value="${esc(nha)}"></label>
      <button class="cta2" id="dbBat">Bật đồng bộ</button>
      ${DB.loi ? `<p class="tip rain">${esc(DB.loi)}</p>` : ""}`}
    <p class="note">Dữ liệu trên máy được gộp với dữ liệu trên Sheet: mục nào sửa sau cùng thì giữ. App tự lấy dữ liệu mới khi mở lại và mỗi 45 giây.</p>`;
  const nutBat = document.getElementById("dbBat");
  if (nutBat) nutBat.onclick = async () => {
    const u = document.getElementById("dbUrl").value.trim(), n = document.getElementById("dbNha").value.trim();
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(u)) { alert("URL phải là link ứng dụng web Apps Script (https://script.google.com/…/exec)."); return; }
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(n)) { alert("Mã nhà cần 8–64 ký tự chữ, số."); return; }
    nutBat.disabled = true; nutBat.textContent = "Đang đồng bộ…";
    const r = await dbBatDau(u, n);
    if (!r.ok) { dbTat(); DB.loi = DB.loi || "Không kết nối được"; pageDongBo(); return; }
    location.replace("#/dong-bo");
    DB.onDoi(); headerFoot();
  };
  const ngay = document.getElementById("dbNgay");
  if (ngay) ngay.onclick = async () => { ngay.disabled = true; ngay.textContent = "Đang đồng bộ…"; await dbGui(); const d = await dbKeo(); if (d) DB.onDoi(); pageDongBo(); };
  const chep = document.getElementById("dbChep");
  if (chep) chep.onclick = async () => {
    try { if (navigator.share) await navigator.share({ title: "Cá Chef – đồng bộ trong nhà", url: link }); else { await navigator.clipboard.writeText(link); chep.textContent = "Đã chép ✓"; } }
    catch { document.getElementById("dbLink").select(); }
  };
  const tat = document.getElementById("dbTat");
  if (tat) tat.onclick = () => { if (confirm("Tắt đồng bộ trên máy này?")) { dbTat(); headerFoot(); pageDongBo(); } };
}
function headerFoot() {
  const a = document.querySelector('#foot a[href="#/dong-bo"]');
  if (a) a.textContent = `☁ Đồng bộ${dbBat() ? " (đang bật)" : ""}`;
}

// ---------- Điều hướng ----------
// ---------- Duyệt món từ Món Ngon Mỗi Ngày ----------
// Danh mục (mnmn.json, tải khi mở trang) để chủ nhà chọn món muốn thêm; ✓/✗ lưu ở cachef.duyet (đồng bộ cả nhà).
// Món ✓ được Claude đưa vào app sau: cách làm viết lại, gắn nhãn tay – trang này không tự thêm món.
const DUYET_KEY = "cachef.duyet";
const NHOM_DM = { man: "Mặn", canh: "Canh, súp", rau: "Rau", goi: "Gỏi", lau: "Lẩu", mot_to: "Một tô", banh_che: "Bánh, chè", do_uong: "Đồ uống", chay: "Chay", au: "Món Âu" };
const NHOM_BUA = ["man", "canh", "rau", "goi", "lau", "mot_to"];
const NL_MUA_KEY = "cachef.nl_mua"; // chủ nhà chấm nguyên liệu: { "tên gọn": { v: 1 dễ mua | -1 khó mua } }
function nlMuaLS() { try { return JSON.parse(localStorage.getItem(NL_MUA_KEY) || "{}") || {}; } catch { return {}; } }
function datNlMua(ten, v) {
  const d = nlMuaLS();
  if (d[ten]?.v === v) delete d[ten]; else d[ten] = { v, t: dayStr(0) };
  try { ghiLS(NL_MUA_KEY, d); } catch { /* chặn lưu */ }
}
const nlCua = (m) => (m.nl_chuan || "").split("|").filter(Boolean);
// Độ dễ mua của món theo nguyên liệu chủ nhà đã chấm: món có thứ khó mua xếp sau.
function deMua(m, nm) {
  const nl = nlCua(m), kho = nl.filter((x) => nm[x]?.v === -1), de = nl.filter((x) => nm[x]?.v === 1).length;
  return { kho, diem: kho.length * 10 - (nl.length ? de / nl.length : 0) };
}
function duyetLS() { try { return JSON.parse(localStorage.getItem(DUYET_KEY) || "{}") || {}; } catch { return {}; } }
function datDuyet(ma, v) {
  const d = duyetLS();
  if (d[ma]?.v === v) delete d[ma]; else d[ma] = { v, t: dayStr(0) };
  try { ghiLS(DUYET_KEY, d); } catch { /* chặn lưu */ }
}
async function taiDanhMuc() {
  if (!S.dm) S.dm = (await fetch(`mnmn.json?v=${S.ver || Date.now()}`).then((x) => x.json())).mon || [];
  return S.dm;
}
async function pageDuyet(q0) {
  S.dmLoc = S.dmLoc || "bua";
  if (q0 != null) S.dmQ = q0;
  S.dmSo = S.dmSo || 40;
  if (!S.dm) $app.innerHTML = '<p class="muted">Đang tải danh mục…</p>';
  let ds;
  try { ds = await taiDanhMuc(); } catch { $app.innerHTML = '<p class="muted">Chưa tải được danh mục – thử lại khi có mạng.</p>'; return; }
  const loc = ["bua", ...NHOM_BUA, "khac", "chon", "bo"];
  const tenLoc = { bua: "Hợp bữa cơm", khac: "Bánh · uống · chay · Âu", chon: "✓ Đã chọn", bo: "✗ Đã bỏ", ...NHOM_DM };
  if (S.dmXem === "nl") return pageDuyetNl(ds);
  $app.innerHTML = `<h1 class="ptitle">Duyệt món mới<small id="dm-dem"></small></h1>
    <div class="seg"><a href="#/duyet-mon" class="on">Món</a><a href="#/duyet-mon" data-xem="nl">Nguyên liệu</a></div>
    <p class="note">Danh mục ${ds.filter((m) => !m.trong_app).length} món của Món Ngon Mỗi Ngày chưa có trong app. Bấm ✓ món muốn thêm, ✗ món không hợp.
      Chọn xong nhắn Claude "thêm món đã duyệt": món sẽ được phân loại, viết lại cách làm rồi mới vào gợi ý.</p>
    <input id="dm-q" class="search" type="search" placeholder="Tìm món hoặc nguyên liệu – gõ không dấu được" value="${esc(S.dmQ || "")}">
    <div class="filt">${loc.map((v) => `<button data-l="${v}" class="${v === S.dmLoc ? "on" : ""}">${tenLoc[v]}</button>`).join("")}</div>
    <div id="dm-list"></div>`;
  const q = document.getElementById("dm-q");
  q.oninput = () => { S.dmQ = q.value; S.dmSo = 40; veDuyet(); };
  $app.querySelectorAll("[data-l]").forEach((b) => (b.onclick = () => { S.dmLoc = b.dataset.l; S.dmSo = 40; pageDuyet(); }));
  $app.querySelector("[data-xem]").onclick = (e) => { e.preventDefault(); S.dmXem = "nl"; pageDuyet(); };
  veDuyet();
}
// Nguyên liệu gộp từ danh mục: chủ nhà chấm dễ mua / khó mua; trang Món dùng để xếp món dễ nấu lên trước.
function pageDuyetNl(ds) {
  S.nlPham = S.nlPham || "chon"; S.nlLoc = S.nlLoc || "chua"; S.nlSo = S.nlSo || 60;
  const pham = { chon: "Món đã ✓", bua: "Món hợp bữa chưa duyệt", tat: "Cả danh mục" }, loc = { chua: "Chưa chấm", de: "Dễ mua", kho: "Khó mua", tat: "Tất cả" };
  $app.innerHTML = `<h1 class="ptitle">Duyệt món mới<small id="nl-dem"></small></h1>
    <div class="seg"><a href="#/duyet-mon" data-xem="mon">Món</a><a href="#/duyet-mon" class="on">Nguyên liệu</a></div>
    <p class="note">Nguyên liệu gộp từ các món, xếp theo số món dùng. Bấm <b>Dễ</b> nếu mua dễ ở Phan Rang, <b>Khó</b> nếu phải đặt, đi xa hay khó kiếm.
      Món có nguyên liệu khó sẽ xếp sau ở trang Món và hiện "Cần: …".</p>
    <input id="nl-q" class="search" type="search" placeholder="Tìm nguyên liệu – gõ không dấu được" value="${esc(S.nlQ || "")}">
    <div class="filt">${Object.entries(pham).map(([k, t]) => `<button data-p="${k}" class="${k === S.nlPham ? "on" : ""}">${t}</button>`).join("")}</div>
    <div class="filt">${Object.entries(loc).map(([k, t]) => `<button data-c="${k}" class="${k === S.nlLoc ? "on" : ""}">${t}</button>`).join("")}</div>
    <div id="nl-list"></div>`;
  $app.querySelector("[data-xem]").onclick = (e) => { e.preventDefault(); S.dmXem = "mon"; pageDuyet(); };
  const q = document.getElementById("nl-q");
  q.oninput = () => { S.nlQ = q.value; S.nlSo = 60; veNl(ds); };
  $app.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => { S.nlPham = b.dataset.p; S.nlSo = 60; pageDuyetNl(ds); }));
  $app.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => { S.nlLoc = b.dataset.c; S.nlSo = 60; pageDuyetNl(ds); }));
  veNl(ds);
}
function veNl(ds) {
  const dd = duyetLS(), nm = nlMuaLS(), words = plain(S.nlQ || "").split(/\s+/).filter(Boolean);
  // Món đã ✓ thì tính cả khi đã thêm vào app (đợt duyệt) – chủ nhà chấm nguyên liệu cho chính các món đó.
  const trongPham = (m) => S.nlPham === "chon" ? dd[m.ma]?.v === 1 : !m.trong_app && (S.nlPham === "bua" ? !dd[m.ma] && NHOM_BUA.includes(m.nhom) : true);
  const dem = new Map();
  for (const m of ds) if (trongPham(m)) for (const x of nlCua(m)) { const e = dem.get(x) || { n: 0, mon: [] }; e.n++; if (e.mon.length < 3) e.mon.push(m.ten); dem.set(x, e); }
  const hop = ([x]) => (S.nlLoc === "tat" || (S.nlLoc === "chua" ? !nm[x] : S.nlLoc === "de" ? nm[x]?.v === 1 : nm[x]?.v === -1)) && words.every((w) => plain(x).includes(w));
  const list = [...dem].filter(hop).sort((a, b) => b[1].n - a[1].n);
  const daCham = [...dem.keys()].filter((x) => nm[x]).length;
  document.getElementById("nl-dem").textContent = `${dem.size} nguyên liệu · đã chấm ${daCham}`;
  document.getElementById("nl-list").innerHTML = list.length ? `<div class="list">${list.slice(0, S.nlSo).map(([x, e]) => `
    <div class="li dm-li"><span class="tx"><b>${esc(x)}</b><span class="meta">${e.n} món · ${esc(e.mon.join(", "))}${e.n > 3 ? "…" : ""}</span></span>
      <span class="dm-nut nl-nut"><button data-de="${esc(x)}" class="${nm[x]?.v === 1 ? "on" : ""}">Dễ</button><button data-kho="${esc(x)}" class="${nm[x]?.v === -1 ? "on bo" : ""}">Khó</button></span></div>`).join("")}</div>
    ${list.length > S.nlSo ? `<button class="btn" id="nl-them">Xem thêm (${list.length - S.nlSo})</button>` : ""}`
    : '<p class="muted">Không còn nguyên liệu nào ở mục này.</p>';
  document.getElementById("nl-them")?.addEventListener("click", () => { S.nlSo += 60; veNl(ds); });
  document.querySelectorAll("[data-de]").forEach((b) => (b.onclick = () => { datNlMua(b.dataset.de, 1); veNl(ds); }));
  document.querySelectorAll("[data-kho]").forEach((b) => (b.onclick = () => { datNlMua(b.dataset.kho, -1); veNl(ds); }));
}
function veDuyet() {
  const dd = duyetLS(), nm = nlMuaLS(), v = S.dmLoc, words = plain(S.dmQ || "").split(/\s+/).filter(Boolean);
  const hop = (m) => v === "chon" ? dd[m.ma]?.v === 1 : v === "bo" ? dd[m.ma]?.v === -1
    : !dd[m.ma] && (v === "bua" ? NHOM_BUA.includes(m.nhom) : v === "khac" ? !NHOM_BUA.includes(m.nhom) : m.nhom === v);
  const list = S.dm.filter((m) => !m.trong_app && hop(m) && words.every((w) => plain(m.ten + " " + (m.nguyen_lieu || "")).includes(w)))
    .map((m) => ({ ...m, _de: deMua(m, nm) }))
    .sort((a, b) => !a.anh - !b.anh || a._de.diem - b._de.diem); // bài đọc được đủ lên trước, rồi món dễ mua nguyên liệu
  const soChon = Object.values(dd).filter((x) => x.v === 1).length;
  document.getElementById("dm-dem").textContent = `${list.length} món · đã chọn ${soChon}`;
  document.getElementById("dm-list").innerHTML = list.length ? `<div class="list">${list.slice(0, S.dmSo).map((m) => `
    <div class="li dm-li">${m.anh ? `<img class="dm-img" src="${esc(m.anh)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : '<span class="dm-img"></span>'}
      <span class="tx"><a href="${esc(m.url)}" target="_blank" rel="noopener"><b>${esc(m.ten)}</b></a>
        <span class="meta">${NHOM_DM[m.nhom] || ""}${m.phut ? ` · ${m.phut}′` : ""}${m.nguyen_lieu ? ` · ${esc(m.nguyen_lieu.split("|").slice(0, 4).join(", "))}` : ""}</span>
        ${m._de.kho.length ? `<span class="meta can">⚠ Cần: ${esc(m._de.kho.join(", "))}</span>` : ""}</span>
      <span class="dm-nut"><button data-ok="${m.ma}" class="${dd[m.ma]?.v === 1 ? "on" : ""}" aria-label="Chọn">✓</button><button data-bo="${m.ma}" class="${dd[m.ma]?.v === -1 ? "on bo" : ""}" aria-label="Bỏ">✗</button></span>
    </div>`).join("")}</div>${list.length > S.dmSo ? `<button class="btn" id="dm-them">Xem thêm (${list.length - S.dmSo})</button>` : ""}`
    : `<p class="muted">${v === "chon" ? "Chưa chọn món nào." : "Không thấy món nào."}</p>`;
  document.getElementById("dm-them")?.addEventListener("click", () => { S.dmSo += 40; veDuyet(); });
  document.querySelectorAll("[data-ok]").forEach((b) => (b.onclick = () => { datDuyet(b.dataset.ok, 1); veDuyet(); }));
  document.querySelectorAll("[data-bo]").forEach((b) => (b.onclick = () => { datDuyet(b.dataset.bo, -1); veDuyet(); }));
}

// Sang ngày mới (app để mở qua nửa đêm): tải lại để dựng bữa theo ngày mới, trừ khi đang nấu từng bước.
function sangNgay() {
  if (S.ngayMo && today() !== S.ngayMo && !location.hash.startsWith("#/nau/")) { location.reload(); return true; }
  return false;
}
function route() {
  if (sangNgay()) return;
  const h = (location.hash.slice(1) || "/").split("?")[0];
  const [, page, arg, arg2] = h.split("/");
  const tab = page === "lich" ? "lich" : page === "mon" || page === "yeu-thich" || page === "duyet-mon" ? "mon" : page === "tu-lanh" ? "tu-lanh" : page === "di-cho" ? "di-cho" : page === "nau" ? "" : "home";
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === tab));
  if (page !== "nau") { document.body.classList.remove("cook"); giuManHinh(false); }
  if (page === "lich") pageCalendar(arg && decodeURIComponent(arg));
  else if (page === "ngay-mai") pageHome(1);
  else if (page === "mon" && arg) {
    if (S.lastMon !== arg) S.tabMon = "nl";
    S.lastMon = arg;
    const ma = decodeURIComponent(arg), xong = arg2 === "xong";
    if (xong && !(dgMon(ma).nau || []).includes(dayStr(0))) saveDanhGia(ma, { nau: [...(dgMon(ma).nau || []), dayStr(0)] });
    // Ghi "đã nấu" một lần: bỏ "/xong" khỏi địa chỉ để tải lại hay đồng bộ vẽ lại không ghi lại món đã bỏ tick.
    if (xong) try { history.replaceState(null, "", `#/mon/${arg}`); } catch { /* trình duyệt chặn */ }
    pageRecipe(ma, xong);
  }
  else if (page === "yeu-thich") { S.vaiLoc = "yt"; pageAll(); }
  else if (page === "mon") pageAll();
  else if (page === "tu-lanh") pageFridge();
  else if (page === "di-cho") pageDiCho();
  else if (page === "dong-bo") pageDongBo();
  else if (page === "ba-bau") pageBau();
  else if (page === "duyet-mon") pageDuyet(new URLSearchParams(location.hash.split("?")[1] || "").get("q"));
  else if (page === "nau" && arg) pageCook(decodeURIComponent(arg), Number(arg2 || 1) - 1);
  else pageHome();
  if (!(page === "lich" && arg)) window.scrollTo(0, 0);
}

// Cài lên màn hình chính: Android/Chrome có sự kiện beforeinstallprompt (bấm là cài); iPhone/iPad chỉ cài được bằng
// Safari › Chia sẻ › "Thêm vào MH chính" nên hiện hướng dẫn. Đã mở dạng app hoặc đã bấm "Để sau" thì không nhắc.
const CAI_KEY = "cachef.cai_app";
let loiMoiCai = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); loiMoiCai = e; if (location.hash.length <= 2) route(); });
window.addEventListener("appinstalled", () => { loiMoiCai = null; try { localStorage.setItem(CAI_KEY, "da_cai"); } catch { /* chặn lưu */ } });
const laApp = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const laIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function nhacCaiApp() {
  let bo = "";
  try { bo = localStorage.getItem(CAI_KEY) || ""; } catch { /* chặn lưu */ }
  if (laApp() || bo || (!loiMoiCai && !laIos())) return "";
  return `<div class="nhac cai-app"><span class="ic"><img src="icon-192.png" alt=""></span><span class="tx"><b>Cài Cá Chef lên màn hình chính</b>
    <span class="meta">${loiMoiCai ? "Mở nhanh như app, không cần gõ địa chỉ, mở được cả khi sóng yếu"
      : "Trong Safari: bấm nút Chia sẻ <b>⎙</b> › <b>Thêm vào MH chính</b> › Thêm"}</span>
    <span class="cai-nut">${loiMoiCai ? '<button class="cta2" id="caiApp">📲 Cài app</button>' : ""}<button class="link" id="caiSau">Để sau</button></span></span></div>`;
}
document.addEventListener("click", async (e) => {
  if (e.target.id === "caiApp" && loiMoiCai) { loiMoiCai.prompt(); await loiMoiCai.userChoice; loiMoiCai = null; route(); }
  if (e.target.id === "caiSau") { try { localStorage.setItem(CAI_KEY, "de_sau"); } catch { /* chặn lưu */ } e.target.closest(".cai-app")?.remove(); }
});

// Service worker: lưu app và dữ liệu để mở được khi sóng yếu (ở chợ), cài lên màn hình chính.
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1"))
  navigator.serviceWorker.register("sw.js").catch(() => { /* không hỗ trợ: chạy như trang web thường */ });

load().then(() => { headerBar(); window.addEventListener("hashchange", route); route(); })
  .catch((e) => { $app.innerHTML = `<div class="box">Lỗi tải dữ liệu: ${esc(e.message)}</div>`; });
