"use strict";
/* 비드핏 SW 앱. 판정 로직은 pipeline/collect.py qualify()와 같은 기준을 쓴다.
   상태: fit(자격 적합) / check(확인 필요) / out(제외) */

const REGIONS = ["서울특별시","부산광역시","대구광역시","인천광역시","광주광역시","대전광역시","울산광역시","세종특별자치시","경기도","강원특별자치도","충청북도","충청남도","전북특별자치도","전라남도","경상북도","경상남도","제주특별자치도"];
const INDUSTRIES = [
  { code: "1468", label: "1468 소프트웨어사업자" },
  { code: "0036", label: "0036 정보통신공사업" },
  { code: "1426", label: "1426 소프트웨어사업자(패키지)" },
  { code: "1189", label: "1189 정보처리" }
];
const COLLECTED_INDUSTRY = "1468"; // 현재 수집 범위
const PAGE_SIZE = 30;

function parseDt(v) {
  if (!v) return null;
  const str = String(v);
  const d = new Date(str.includes("T") ? str : str.replace(" ", "T") + "+09:00");
  return isNaN(d) ? null : d;
}

/** profile: {region, industries[], maxPrice} → {status, reasons[]} */
function judge(bid, profile, now) {
  now = now || new Date();
  const hard = [], soft = [];
  const close = parseDt(bid.closeAt);
  if (close && close < now) hard.push("마감이 지났어요 (" + fmtDate(close) + ")");
  if (bid.price && bid.price > profile.maxPrice)
    hard.push("추정가격 " + fmtWon(bid.price) + "이 상한 " + fmtWon(profile.maxPrice) + "을 넘어요");
  if (bid.regions && bid.regions.length && !bid.regions.includes(profile.region))
    hard.push("지역제한 " + bid.regions.join("·") + "라 소재지(" + profile.region + ")로는 못 들어가요");
  if (bid.industryLimit && !profile.industries.includes(COLLECTED_INDUSTRY))
    hard.push("업종코드 " + COLLECTED_INDUSTRY + " 보유가 필요해요");
  if (!close) soft.push("마감일시가 목록에 없어요. 원문에서 확인하세요");
  if (close && close >= now && close - now <= 3 * 864e5)
    soft.push("마감 " + dday(close, now) + ", 서둘러 확인해야 해요");
  const status = hard.length ? "out" : (soft.length ? "check" : "fit");
  return { status, reasons: hard.concat(soft) };
}

function fmtWon(n) {
  if (!n) return "금액 미공개";
  if (n >= 1e8) {
    const v = n / 1e8;
    return (v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, "")) + "억 원";
  }
  return Math.round(n / 1e4).toLocaleString("ko-KR") + "만 원";
}
function fmtDate(d) {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", month: "numeric", day: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false
  }).formatToParts(d);
  const get = t => parts.find(p => p.type === t).value;
  return `${get("month")}월 ${get("day")}일 ${get("hour")}:${get("minute")}`;
}
function dday(close, now) {
  const days = Math.ceil((close - (now || new Date())) / 864e5);
  return days <= 0 ? "오늘" : "D-" + days;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { judge, fmtWon, parseDt, REGIONS, INDUSTRIES };
}

/* ---------- 브라우저 앱 ---------- */
if (typeof document !== "undefined") {
  const $ = (s) => document.querySelector(s);
  const state = {
    data: null, tab: "all", shown: PAGE_SIZE,
    profile: loadProfile()
  };

  function loadProfile() {
    try {
      const p = JSON.parse(localStorage.getItem("bidfit-profile") || "null");
      if (p && REGIONS.includes(p.region)) return p;
    } catch (e) { /* 무시 */ }
    return { region: "서울특별시", industries: ["1468"], maxPrice: 500000000 };
  }
  function saveProfile() {
    try { localStorage.setItem("bidfit-profile", JSON.stringify(state.profile)); } catch (e) { /* 무시 */ }
  }

  function initControls() {
    const regionSel = $("#region");
    regionSel.innerHTML = REGIONS.map(r =>
      `<option ${r === state.profile.region ? "selected" : ""}>${r}</option>`).join("");
    regionSel.addEventListener("change", () => { state.profile.region = regionSel.value; refresh(); });

    const chips = $("#industryChips");
    chips.innerHTML = INDUSTRIES.map(i =>
      `<button type="button" class="chip" data-code="${i.code}" aria-pressed="${state.profile.industries.includes(i.code)}">${i.label}</button>`).join("");
    chips.addEventListener("click", (e) => {
      const btn = e.target.closest(".chip"); if (!btn) return;
      const code = btn.dataset.code;
      const list = state.profile.industries;
      const at = list.indexOf(code);
      if (at >= 0) list.splice(at, 1); else list.push(code);
      btn.setAttribute("aria-pressed", String(at < 0));
      refresh();
    });

    const range = $("#maxPrice");
    range.value = state.profile.maxPrice;
    range.addEventListener("input", () => {
      state.profile.maxPrice = Number(range.value);
      $("#priceOut").textContent = fmtWon(state.profile.maxPrice) + " 이하";
      refresh(false);
    });
    $("#priceOut").textContent = fmtWon(state.profile.maxPrice) + " 이하";

    $("#hideClosed").addEventListener("change", () => refresh());
    $("#onlyFit").addEventListener("change", (e) => {
      state.tab = e.target.checked ? "fit" : "all"; syncTabs(); refresh();
    });
    $("#query").addEventListener("input", () => refresh(false));
    $("#sort").addEventListener("change", () => refresh(false));
    document.querySelector(".tabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tab]"); if (!btn) return;
      state.tab = btn.dataset.tab;
      $("#onlyFit").checked = state.tab === "fit";
      syncTabs(); refresh();
    });
    $("#more").addEventListener("click", () => { state.shown += PAGE_SIZE; render(); });
  }
  function syncTabs() {
    document.querySelectorAll(".tabs [data-tab]").forEach(b =>
      b.setAttribute("aria-selected", String(b.dataset.tab === state.tab)));
  }

  function judged() {
    const now = new Date();
    return state.data.bids.map(b => ({ bid: b, ...judge(b, state.profile, now) }));
  }

  function refresh(resetShown = true) {
    saveProfile();
    if (resetShown) state.shown = PAGE_SIZE;
    render();
    updateSubscribeNote();
  }

  function render() {
    if (!state.data) return;
    const now = new Date();
    const all = judged();
    const hideClosed = $("#hideClosed").checked;
    const visible = all.filter(x => !hideClosed || !(parseDt(x.bid.closeAt) < now));
    const counts = { all: visible.length, fit: 0, check: 0, out: 0 };
    visible.forEach(x => counts[x.status]++);
    $("#cntAll").textContent = counts.all.toLocaleString();
    $("#cntFit").textContent = counts.fit.toLocaleString();
    $("#cntCheck").textContent = counts.check.toLocaleString();
    $("#cntOut").textContent = counts.out.toLocaleString();

    const fitSum = visible.filter(x => x.status !== "out")
      .reduce((s, x) => s + (x.bid.price || 0), 0);
    $("#summary").innerHTML =
      `<div class="row"><span>들어갈 수 있는 공고</span><strong class="num">${(counts.fit + counts.check).toLocaleString()}건</strong></div>` +
      `<div class="row"><span>추정가격 합계</span><span class="num">${fmtWon(fitSum)}</span></div>` +
      `<div class="row"><span>제외</span><span class="num">${counts.out.toLocaleString()}건</span></div>`;

    const q = $("#query").value.trim().toLowerCase();
    let rows = visible.filter(x => state.tab === "all" || x.status === state.tab);
    if (q) rows = rows.filter(x =>
      (x.bid.title + " " + x.bid.agency).toLowerCase().includes(q));
    const sort = $("#sort").value;
    rows.sort((a, b) => {
      if (sort === "priceDesc") return b.bid.price - a.bid.price;
      if (sort === "priceAsc") return a.bid.price - b.bid.price;
      if (sort === "posted") return String(b.bid.postedAt).localeCompare(String(a.bid.postedAt));
      return String(a.bid.closeAt).localeCompare(String(b.bid.closeAt));
    });

    const page = rows.slice(0, state.shown);
    $("#list").innerHTML = page.map(x => bidHtml(x, now)).join("");
    $("#empty").hidden = rows.length > 0;
    const more = $("#more");
    more.hidden = rows.length <= state.shown;
    more.textContent = `더 보기 (${(rows.length - state.shown).toLocaleString()}건 남음)`;
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function bidHtml(x, now) {
    const b = x.bid, close = parseDt(b.closeAt);
    const label = { fit: "자격 적합", check: "확인 필요", out: "제외" }[x.status];
    const urgent = close && close >= now && close - now <= 3 * 864e5;
    const meta = [
      `<span>${esc(b.agency)}</span>`,
      `<span class="price num">추정 ${fmtWon(b.price)}</span>`,
      close ? `<span class="${urgent ? "urgent" : ""}">마감 ${fmtDate(close)}${close >= now ? " (" + dday(close, now) + ")" : ""}</span>` : "",
      `<span>${b.regions.length ? "지역제한 " + esc(b.regions.join("·")) : "지역제한 없음"}</span>`,
      b.industryLimit ? `<span>업종 ${COLLECTED_INDUSTRY}</span>` : ""
    ].join("");
    const reasons = x.reasons.length
      ? `<ul class="reasons">${x.reasons.map(r => `<li>${esc(r)}</li>`).join("")}</ul>` : "";
    return `<li class="bid ${x.status === "check" ? "warn" : x.status}">
      <div class="bid-top">
        <p class="bid-title"><a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.title)}</a></p>
        <span class="badge ${x.status}">${label}</span>
      </div>
      <p class="bid-meta">${meta}</p>${reasons}
    </li>`;
  }

  function renderAwards() {
    const awards = state.data.awards || [];
    $("#awardNote").textContent = awards.length
      ? `최근 수집한 낙찰 ${state.data.awardTotal}건 중 ${awards.length}건이에요. 얼마에, 몇 곳이 붙어서 낙찰됐는지 볼 수 있습니다.`
      : "아직 수집한 낙찰이 없어요.";
    $("#awardBody").innerHTML = awards.map(a => `<tr>
      <td>${esc(a.title)}</td><td>${esc(a.agency)}</td><td>${esc(a.winner)}</td>
      <td class="r">${fmtWon(a.amount)}</td>
      <td class="r">${a.rate ? a.rate.toFixed(1) + "%" : "-"}</td>
      <td class="r">${a.participants || "-"}</td></tr>`).join("");
  }

  function updateSubscribeNote() {
    const p = state.profile;
    $("#subProfileNote").textContent =
      `지금 프로필(${p.region}, 업종 ${p.industries.join("·") || "없음"}, ${fmtWon(p.maxPrice)} 이하) 기준으로 신청돼요.`;
  }

  function initSubscribe() {
    const cfg = window.BIDFIT_CONFIG || {};
    $("#subscribeForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const msg = $("#subMsg"), btn = $("#subSubmit");
      const email = $("#subEmail").value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        msg.className = "form-msg err"; msg.textContent = "이메일 주소를 다시 확인해주세요."; return;
      }
      if (!$("#subConsent").checked) {
        msg.className = "form-msg err"; msg.textContent = "수신 동의에 체크해야 신청할 수 있어요."; return;
      }
      if (!cfg.subscribeEndpoint) {
        msg.className = "form-msg err";
        msg.textContent = "알림 신청은 아직 열리지 않았어요. 서버 연결이 끝나면 이 자리에서 바로 신청할 수 있습니다.";
        return;
      }
      btn.disabled = true; msg.className = "form-msg"; msg.textContent = "신청 중이에요.";
      try {
        const res = await fetch(cfg.subscribeEndpoint, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email, company: $("#subCompany").value.trim(),
            profile: state.profile, consent: true
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "신청에 실패했어요.");
        msg.className = "form-msg ok";
        msg.textContent = data.message || "신청됐어요. 확인 메일을 보냈으니 링크를 눌러주세요.";
      } catch (err) {
        msg.className = "form-msg err";
        msg.textContent = err.message + " 잠시 후 다시 시도해주세요.";
      } finally { btn.disabled = false; }
    });
  }

  function initPolar() {
    const cfg = (window.BIDFIT_CONFIG || {}).polarCheckout || {};
    let ready = false;
    document.querySelectorAll("[data-polar]").forEach(btn => {
      const url = cfg[btn.dataset.polar];
      if (url) { ready = true; btn.addEventListener("click", () => location.href = url); }
      else {
        btn.addEventListener("click", () => {
          $("#polarNote").textContent = "유료 결제는 아직 열리지 않았어요. 무료 알림부터 신청해두시면 열리는 대로 알려드릴게요.";
          document.querySelector("#subscribe").scrollIntoView({ behavior: "smooth" });
        });
      }
    });
    if (!ready) $("#polarNote").textContent = "유료 플랜은 결제 연결이 끝나면 열립니다. 지금은 무료로 쓸 수 있어요.";
  }

  async function boot() {
    initControls(); initSubscribe(); initPolar(); updateSubscribeNote();
    try {
      const res = await fetch("data/bids.json");
      if (!res.ok) throw new Error(res.status);
      state.data = await res.json();
      const at = parseDt(state.data.collectedAt);
      $("#dataStamp").textContent = at
        ? `${fmtDate(at)} 수집 · 공고 ${state.data.bids.length.toLocaleString()}건`
        : `공고 ${state.data.bids.length.toLocaleString()}건`;
      render(); renderAwards();
    } catch (e) {
      $("#dataStamp").textContent = "데이터를 불러오지 못했어요";
      $("#empty").hidden = false;
      $("#empty").textContent = "공고 데이터를 불러오지 못했어요. 새로고침해보세요.";
    }
  }
  boot();
}
