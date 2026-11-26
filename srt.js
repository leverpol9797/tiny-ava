// SRT -> timed speech. Runs after app.js (both are ES modules).
const T = window.__tiny;
const { getWorker, speedEl, pitchEl, rangeEl, encodeWav, outEl } = T;

const ID_BASE = 1000000;
let seq = 0, running = false, cancelled = false, lastUrl = null;

function parseSrt(text) {
  text = text.replace(/^\uFEFF/, "").replace(/\r/g, "");
  const items = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const m = lines[i].match(/(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) continue;
    const start = +m[1] * 3600 + +m[2] * 60 + +m[3] + parseFloat("0." + m[4]);
    const end = +m[5] * 3600 + +m[6] * 60 + +m[7] + parseFloat("0." + m[8]);
    const t = lines.slice(i + 1).join(" ")
      .replace(/<[^>]*>/g, "").replace(/\{[^}]*\}/g, "").replace(/\s+/g, " ").trim();
    if (t) items.push({ start, end, text: t });
  }
  return items;
}

function synth(text, speed) {
  return new Promise((resolve, reject) => {
    const w = getWorker();
    const id = ID_BASE + ++seq;
    const onMsg = (ev) => {
      const m = ev.data;
      if (m.id !== id) return;
      if (m.type === "done") {
        w.removeEventListener("message", onMsg);
        resolve({ audio: m.audio, sr: m.sampleRate });
      } else if (m.type === "error") {
        w.removeEventListener("message", onMsg);
        reject(new Error(m.message || "synthesis error"));
      }
    };
    w.addEventListener("message", onMsg);
    w.postMessage({
      type: "speak", id, text, speed,
      pitchShift: Number(pitchEl.value) * 0.058,
      pitchRange: Number(rangeEl.value),
    });
  });
}

// ---- WSOLA time compression (speeds up audio, keeps pitch) ----
function wsola(x, factor) {
  const N = 960, Hs = 480, D = 240;
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const outLen = Math.ceil(x.length / factor);
  const y = new Float32Array(outLen + N);
  let prev = 0;
  for (let k = 0; k * Hs < outLen; k++) {
    const outPos = k * Hs;
    let pos = 0;
    if (k > 0) {
      const nominal = Math.round(k * Hs * factor);
      const ref = prev + Hs;
      let best = nominal, bestC = -Infinity;
      for (let d = -D; d <= D; d += 4) {
        const c = nominal + d;
        if (c < 0 || c + N > x.length || ref + N > x.length) continue;
        let sum = 0;
        for (let i = 0; i < N; i += 4) sum += x[ref + i] * x[c + i];
        if (sum > bestC) { bestC = sum; best = c; }
      }
      pos = best;
    }
    for (let i = 0; i < N; i++) y[outPos + i] += win[i] * (x[pos + i] || 0);
    prev = pos;
  }
  return y.subarray(0, outLen);
}

// ---- UI ----
const sec = document.createElement("section");
sec.dir = "rtl";
sec.style.cssText = "margin:20px 0;padding:16px;border:1px solid var(--line);border-radius:12px;background:var(--soft)";
sec.innerHTML = `
  <h3 style="margin:0 0 10px">خواندن فایل زیرنویس (SRT) طبق زمان‌بندی</h3>
  <input type="file" id="srtFile" accept=".srt,.txt">
  <div style="margin:12px 0;display:flex;gap:8px;flex-wrap:wrap">
    <button type="button" class="main" id="srtGo" disabled>ساخت صدا</button>
    <button type="button" class="sec" id="srtStop" hidden>توقف</button>
  </div>
  <progress id="srtProg" value="0" max="1" hidden></progress>
  <div id="srtStatus" style="margin:8px 0;color:var(--muted)"></div>
  <audio id="srtPlayer" controls hidden style="width:100%"></audio>
  <a class="btn" id="srtDl" hidden download="srt-voice.wav">دانلود فایل WAV</a>`;
outEl.parentNode.insertBefore(sec, outEl);

const q = (id) => sec.querySelector("#" + id);
const fileEl = q("srtFile"), goEl = q("srtGo"), stopEl = q("srtStop");
const progEl2 = q("srtProg"), stEl = q("srtStatus"), audEl = q("srtPlayer"), dlEl2 = q("srtDl");
let items = [];

fileEl.onchange = async () => {
  const f = fileEl.files[0];
  if (!f) return;
  items = parseSrt(await f.text());
  goEl.disabled = items.length === 0;
  const dur = items.length ? Math.max(...items.map((x) => x.end)) : 0;
  stEl.textContent = items.length
    ? `${items.length} زیرنویس خوانده شد (طول حدود ${Math.ceil(dur)} ثانیه).`
    : "هیچ زیرنویس معتبری پیدا نشد.";
};

stopEl.onclick = () => { cancelled = true; stEl.textContent = "در حال توقف..."; };

goEl.onclick = async () => {
  if (running || !items.length) return;
  running = true; cancelled = false;
  goEl.disabled = true; stopEl.hidden = false;
  progEl2.hidden = false; progEl2.value = 0;
  audEl.hidden = true; dlEl2.hidden = true;
  try {
    const base = Number(speedEl.value);
    const maxSpeed = Math.max(base, 1.4);
    const chunks = [];
    let sr = 24000, cursor = 0, total = 0, skipped = 0, squeezed = 0, cut = 0;
    const MAXSQUEEZE = 1.8;
    for (let i = 0; i < items.length; i++) {
      if (cancelled) throw new Error("متوقف شد.");
      const it = items[i];
      stEl.textContent = `ساخت ${i + 1} از ${items.length}...`;
      try {
        const startAt = Math.max(it.start, cursor);
        const nextStart = i + 1 < items.length ? items[i + 1].start : Infinity;
        const avail = nextStart === Infinity ? Infinity : Math.max(0.4, nextStart - 0.05 - startAt);
        let r = await synth(it.text, base);
        sr = r.sr;
        let data = r.audio;
        let dur = data.length / sr;
        if (dur > avail) {
          const need = Math.min(base * dur / avail, maxSpeed);
          if (need > base * 1.02) {
            r = await synth(it.text, need);
            data = r.audio;
            dur = data.length / sr;
          }
        }
        if (dur > avail) {
          data = wsola(data, Math.min(dur / avail, MAXSQUEEZE));
          dur = data.length / sr;
          squeezed++;
          if (dur > avail) {
            const n = Math.floor(avail * sr);
            data = data.slice(0, n);
            const fade = Math.min(Math.floor(0.03 * sr), n);
            for (let k = 0; k < fade; k++) data[n - 1 - k] *= k / fade;
            dur = n / sr;
            cut++;
          }
        }
        cursor = startAt + dur;
        chunks.push({ off: Math.round(startAt * sr), data });
        total = Math.max(total, Math.round(cursor * sr));
      } catch (e) {
        skipped++;
      }
      progEl2.value = (i + 1) / items.length;
    }
    if (!chunks.length) throw new Error("هیچ زیرنویسی قابل خواندن نبود.");
    const lastEnd = Math.round(Math.max(...items.map((x) => x.end)) * sr);
    const out = new Float32Array(Math.max(total, lastEnd));
    for (const c of chunks) out.set(c.data, c.off);
    const blob = encodeWav(out, sr);
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(blob);
    audEl.src = lastUrl; audEl.hidden = false;
    dlEl2.href = lastUrl; dlEl2.hidden = false;
    let msg = `تمام شد. طول فایل: ${(out.length / sr).toFixed(1)} ثانیه.`;
    if (skipped) msg += ` ${skipped} زیرنویس رد شد.`;
    if (squeezed) msg += ` ${squeezed} زیرنویس برای جا شدن تندتر شد.`;
    if (cut) msg += ` ${cut} زیرنویس انتهایش بریده شد.`;
    stEl.textContent = msg;
  } catch (e) {
    stEl.textContent = "خطا: " + e.message;
  } finally {
    running = false; goEl.disabled = false; stopEl.hidden = true; progEl2.hidden = true;
  }
};
