"use strict";
(function () {
  var CARDS = window.TAROT_CARDS || [];
  var SPREADS = window.TAROT_SPREADS || [];
  var CONFIG = window.TAROT_CONFIG || {};
  var ARCHIVE_KEY = "tarot-ai-archive-v1";
  var cardById = {};
  CARDS.forEach(function (c) { cardById[c.id] = c; });

  var els = {};
  ["category-chips","spread-search","spread-list","spread-count","spread-info","question-input",
   "question-count","tone-slider","tone-output","tone-word","draw-button","result","result-title","result-question",
   "board","ai-status","ai-reading","reread-button","copy-button",
   "tab-reading","tab-archive","view-reading","view-archive","archive-list","archive-clear",
   "card-modal","modal-position","modal-image","modal-name","modal-meaning"]
   .forEach(function (id) { els[id] = document.getElementById(id); });

  var current = null; // {spread, question, drawn:[{card,reversed,position}], reading, provider}
  var selectedCategory = ""; // "" = すべてのカテゴリ
  var selectedSpreadId = null; // 常に候補の先頭（または選択中）を保持する

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch];
    });
  }

  /* ---------- スプレッド選択 ---------- */
  function categories() {
    var seen = [], map = {};
    SPREADS.forEach(function (s) { if (!map[s.category]) { map[s.category] = 1; seen.push(s.category); } });
    return seen;
  }
  function initCategories() {
    var box = els["category-chips"];
    box.innerHTML = "";
    var all = [{ name: "", label: "すべて", n: SPREADS.length }];
    categories().forEach(function (c) {
      all.push({
        name: c, label: c,
        n: SPREADS.filter(function (s) { return s.category === c; }).length
      });
    });
    all.forEach(function (c) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip" + (selectedCategory === c.name ? " active" : "");
      btn.setAttribute("aria-pressed", selectedCategory === c.name ? "true" : "false");
      btn.innerHTML = esc(c.label) + '<span class="chip-n">' + c.n + "</span>";
      btn.addEventListener("click", function () {
        if (selectedCategory === c.name) return;
        selectedCategory = c.name;
        initCategories();
        renderSpreadOptions();
      });
      box.appendChild(btn);
    });
  }
  function filteredSpreads() {
    var q = els["spread-search"].value.trim();
    return SPREADS.filter(function (s) {
      if (selectedCategory && s.category !== selectedCategory) return false;
      if (q && (s.name + s.category).indexOf(q) === -1) return false;
      return true;
    });
  }
  function renderSpreadOptions(keepId) {
    var list = filteredSpreads();
    // 候補がある限り必ず1件選択された状態にする（初期表示・カテゴリ変更・検索時とも）
    var want = keepId || selectedSpreadId;
    if (!list.some(function (s) { return s.id === want; })) {
      want = list.length ? list[0].id : null;
    }
    selectedSpreadId = want;
    els["spread-count"].textContent = list.length + " 件";
    var box = els["spread-list"];
    box.innerHTML = "";
    if (!list.length) {
      box.innerHTML = '<div class="spread-empty">☾<br>該当するスプレッドがありません。<br>カテゴリや検索のことばを変えてみてください。</div>';
    }
    list.forEach(function (s) {
      var selected = s.id === selectedSpreadId;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "spread-item" + (selected ? " selected" : "");
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", selected ? "true" : "false");
      var preview = s.positions.slice(0, 3).join("・") +
        (s.positions.length > 3 ? " …" : "");
      btn.innerHTML =
        '<span class="spread-orn" aria-hidden="true">' + (selected ? "☾" : "✦") + "</span>" +
        '<span class="spread-main">' +
          '<span class="spread-name">' + esc(s.name) + "</span>" +
          '<span class="spread-meta">' + esc(s.category) + "｜" + s.positions.length + "枚｜" +
            esc(preview) + "</span>" +
        "</span>" +
        '<span class="spread-check" aria-hidden="true">✦</span>';
      btn.addEventListener("click", function () {
        if (selectedSpreadId === s.id) return;
        selectedSpreadId = s.id;
        renderSpreadOptions(s.id);
      });
      box.appendChild(btn);
    });
    updateSpreadInfo();
  }
  function selectedSpread() {
    return SPREADS.filter(function (s) { return s.id === selectedSpreadId; })[0] || null;
  }
  function updateSpreadInfo() {
    var s = selectedSpread();
    if (!s) {
      els["spread-info"].innerHTML =
        '<span class="info-none">スプレッドを選ぶと、ここに配置が表示されます。</span>';
      return;
    }
    els["spread-info"].innerHTML =
      '<div class="info-head"><span class="info-name">☾ ' + esc(s.name) + "</span>" +
      '<span class="info-cat">' + esc(s.category) + "｜" + s.positions.length + "枚</span></div>" +
      '<div class="pos-chips">' + s.positions.map(function (p, i) {
        return '<span class="pos-chip"><b>' + (i + 1) + "</b>" + esc(p) + "</span>";
      }).join("") + "</div>";
  }

  /* ---------- 配置座標（%） ---------- */
  function layoutCoords(layout, n) {
    var i, pts = [];
    switch (layout) {
      case "celtic":
        return { aspect: "1 / 1.08", pts: [[35,50],[35,50],[35,17],[35,83],[13,50],[57,50],[86,83],[86,61],[86,39],[86,17]] };
      case "hexagram":
        return { aspect: "1 / 1.05", pts: [[50,12],[83,31],[83,71],[50,90],[17,71],[17,31],[50,51]] };
      case "horseshoe":
        for (i = 0; i < n; i++) {
          var t = n === 1 ? 0.5 : i / (n - 1);
          pts.push([9 + 82 * t, 78 - 58 * Math.sin(Math.PI * t)]);
        }
        return { aspect: "1 / 0.66", pts: pts };
      case "diamond":
        return { aspect: "1 / 0.95", pts: [[50,14],[82,50],[50,86],[18,50]] };
      case "pyramid":
        return { aspect: "1 / 0.85", pts: [[22,78],[50,78],[78,78],[36,44],[64,44],[50,14]].slice(0, n) };
      case "cross":
        return { aspect: "1 / 0.95", pts: [[50,50],[78,50],[22,50],[50,14],[50,86]] };
      case "circle":
        for (i = 0; i < n; i++) {
          var a = -Math.PI / 2 + (2 * Math.PI * i) / n;
          pts.push([50 + 36 * Math.cos(a), 50 + 38 * Math.sin(a)]);
        }
        return { aspect: "1 / 1", pts: pts };
      case "fork":
        return { aspect: "1 / 0.9", pts: [[50,12],[24,42],[24,80],[76,42],[76,80],[50,58]] };
      default:
        return null; // グリッド表示
    }
  }

  /* ---------- 盤面描画 ---------- */
  function renderBoard(spread, drawn, animate) {
    var board = els["board"];
    board.innerHTML = "";
    var layout = layoutCoords(spread.layout, drawn.length);
    var useAbsolute = layout && layout.pts.length >= drawn.length;
    board.className = useAbsolute ? "absolute" : "grid";
    board.style.aspectRatio = useAbsolute ? layout.aspect : "";
    drawn.forEach(function (d, idx) {
      var slot = document.createElement("div");
      slot.className = "card-slot";
      if (useAbsolute) {
        slot.style.left = layout.pts[idx][0] + "%";
        slot.style.top = layout.pts[idx][1] + "%";
        slot.style.zIndex = spread.layout === "celtic" && idx === 1 ? 3 : 2;
      }
      var crossing = spread.layout === "celtic" && idx === 1;
      slot.innerHTML =
        '<button type="button" class="card' + (crossing ? " crossing" : "") + '" aria-label="' + esc(d.position) + '">' +
          '<span class="card-inner">' +
            '<span class="card-face card-back"><span class="back-moon">☾</span>' +
              '<span class="back-stars">✦✦✦</span></span>' +
            '<span class="card-face card-front' + (d.reversed ? " reversed" : "") + '">' +
              '<img src="' + esc(d.card.image) + '" alt="' + esc(d.card.nameJa) + '" loading="lazy">' +
            "</span>" +
          "</span>" +
        "</button>" +
        '<div class="card-label"><span class="pos">' + (idx + 1) + ". " + esc(d.position) + "</span>" +
        '<span class="card-name"></span></div>';
      var img = slot.querySelector("img");
      img.addEventListener("error", function () {
        var fb = document.createElement("span");
        fb.className = "img-fallback";
        fb.innerHTML = "<span>✦</span><span>" + esc(d.card.nameJa) + "</span><span>" + esc(d.card.nameEn) + "</span>";
        img.replaceWith(fb);
      });
      var btn = slot.querySelector(".card");
      var nameEl = slot.querySelector(".card-name");
      function reveal() {
        btn.classList.add("flipped");
        nameEl.innerHTML = esc(d.card.nameJa) +
          (d.reversed ? ' <span class="rev">（逆位置）</span>' : "（正位置）");
      }
      if (animate) {
        setTimeout(reveal, 250 + idx * 220);
      } else {
        btn.style.transition = "none";
        reveal();
      }
      btn.addEventListener("click", function () { openModal(d); });
      board.appendChild(slot);
    });
  }

  function openModal(d) {
    els["modal-position"].textContent = d.position;
    var img = els["modal-image"];
    img.src = d.card.image;
    img.alt = d.card.nameJa;
    img.className = d.reversed ? "reversed" : "";
    img.onerror = function () { img.removeAttribute("src"); img.alt = d.card.nameJa + "（画像を読み込めませんでした）"; };
    els["modal-name"].textContent = d.card.nameJa + "（" + d.card.nameEn + "）" + (d.reversed ? "・逆位置" : "・正位置");
    els["modal-meaning"].textContent = d.reversed ? d.card.reversed : d.card.upright;
    els["card-modal"].classList.remove("hidden");
  }
  els["card-modal"].addEventListener("click", function (e) {
    if (e.target.hasAttribute("data-close")) els["card-modal"].classList.add("hidden");
  });

  /* ---------- 抽選 ---------- */
  function drawCards(spread) {
    var deck = CARDS.slice();
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
    }
    return spread.positions.map(function (pos, idx) {
      return { position: pos, card: deck[idx], reversed: Math.random() < 0.35 };
    });
  }

  /* ---------- フォールバック・リーディング ---------- */
  function localReading(spread, question, drawn, tone) {
    var lines = [];
    var majors = drawn.filter(function (d) { return d.card.arcana === "大アルカナ"; }).length;
    var reversed = drawn.filter(function (d) { return d.reversed; }).length;
    if (tone >= 8) {
      lines.push("結論から言います。" + (question ? "「" + question + "」について、" : "") +
        "カードは「" + drawn[drawn.length - 1].card.nameJa + "」の示す方向へ進むことを勧めています。迷いを長引かせるより、条件を決めて動く方が流れに合います。");
    } else if (tone <= 3) {
      lines.push("カードをそっと開いてみました。" + (question ? "「" + question + "」という問いに対して、" : "") +
        "今のあなたに必要なのは、焦らず流れを見守ることのようです。一枚ずつ、意味を受け取っていきましょう。");
    } else {
      lines.push((question ? "「" + question + "」について、" : "") +
        "「" + spread.name + "」で読み解きます。全体として、" +
        (majors >= Math.ceil(drawn.length / 2) ? "人生の大きなテーマが動いている時期" : "日常の積み重ねが結果を左右する時期") +
        "を示しています。");
    }
    lines.push("");
    drawn.forEach(function (d) {
      lines.push("【" + d.position + "】" + d.card.nameJa + (d.reversed ? "（逆位置）" : "（正位置）"));
      lines.push(d.reversed ? d.card.reversed : d.card.upright);
    });
    lines.push("");
    if (reversed === 0) {
      lines.push("逆位置が一枚もないのは、流れが素直に進んでいるサインです。今の方向を信じて進んでください。");
    } else if (reversed >= Math.ceil(drawn.length / 2)) {
      lines.push("逆位置が多めです。無理に押し切るより、引っかかっている点を一つずつ解く方が、結果的に近道になります。");
    } else {
      lines.push("逆位置のカードが示す「引っかかり」を意識できれば、全体の流れは味方につけられます。");
    }
    lines.push("※AIリーディングAPIが未設定・利用不可のため、カードの意味データによる簡易リーディングを表示しています。");
    return lines.join("\n");
  }

  /* ---------- AIリーディング ---------- */
  function toneLabel(t) {
    if (t <= 2) return "とてもふんわり";
    if (t <= 4) return "ふんわり";
    if (t <= 6) return "バランス";
    if (t <= 8) return "ズバリ寄り";
    return "とてもズバリ";
  }
  function requestReading() {
    if (!current) return;
    var tone = parseInt(els["tone-slider"].value, 10);
    var spread = current.spread, drawn = current.drawn, question = current.question;
    var apiBase = (CONFIG.API_BASE_URL || "").replace(/\/$/, "");
    els["ai-status"].innerHTML = '<span class="spinner">✦</span> AIが読み解いています…（テイスト ' + tone + "：" + toneLabel(tone) + "）";
    els["ai-reading"].textContent = "";
    els["reread-button"].disabled = true;

    function finish(text, provider, note) {
      current.reading = text;
      current.provider = provider;
      current.tone = tone;
      els["ai-reading"].textContent = text;
      els["ai-status"].textContent = note || "";
      els["reread-button"].disabled = false;
      saveArchive();
    }
    if (!apiBase) {
      finish(localReading(spread, question, drawn, tone), "local",
        "AI API未設定のため簡易リーディングを表示しています（config.jsで設定できます）。");
      return;
    }
    var payload = {
      question: question,
      category: spread.category,
      spreadName: spread.name,
      tone: tone,
      cards: drawn.map(function (d) {
        return {
          position: d.position,
          nameJa: d.card.nameJa,
          nameEn: d.card.nameEn,
          reversed: d.reversed,
          meaning: d.reversed ? d.card.reversed : d.card.upright
        };
      })
    };
    var controller = ("AbortController" in window) ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 60000) : null;
    fetch(apiBase + "/api/reading", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || !data.reading) throw new Error("empty");
      finish(data.reading, data.provider || "ai", "");
    }).catch(function () {
      if (timer) clearTimeout(timer);
      finish(localReading(spread, question, drawn, tone), "local",
        "AIリーディングに接続できなかったため、簡易リーディングを表示しています。");
    });
  }

  /* ---------- アーカイブ（localStorage） ---------- */
  function loadArchive() {
    try {
      var raw = localStorage.getItem(ARCHIVE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }
  function storeArchive(list) {
    try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(list.slice(0, 200))); } catch (e) { /* 容量超過時は無視 */ }
  }
  function saveArchive() {
    if (!current || !current.reading) return;
    var list = loadArchive();
    list.unshift({
      id: Date.now() + "-" + Math.random().toString(36).slice(2, 8),
      date: new Date().toISOString(),
      category: current.spread.category,
      spreadId: current.spread.id,
      spreadName: current.spread.name,
      layout: current.spread.layout,
      question: current.question,
      tone: current.tone,
      provider: current.provider,
      cards: current.drawn.map(function (d) {
        return { position: d.position, cardId: d.card.id, reversed: d.reversed };
      }),
      reading: current.reading
    });
    storeArchive(list);
  }
  function renderArchive() {
    var list = loadArchive();
    var box = els["archive-list"];
    els["archive-clear"].classList.toggle("hidden", list.length === 0);
    if (!list.length) {
      box.innerHTML = '<div class="archive-empty"><span class="empty-moon">☾</span>' +
        "まだアーカイブはありません。<br>占うと、ここに結果がそっと残ります。</div>";
      return;
    }
    box.innerHTML = "";
    list.forEach(function (entry) {
      var div = document.createElement("div");
      div.className = "archive-item";
      var date = new Date(entry.date);
      div.innerHTML =
        "<h4>" + esc(entry.spreadName) + "</h4>" +
        '<div class="archive-meta">' + esc(date.toLocaleString("ja-JP")) + "｜" + esc(entry.category) +
        "｜テイスト " + entry.tone + "（" + toneLabel(entry.tone) + "）" +
        (entry.question ? "<br>質問：" + esc(entry.question) : "") + "</div>" +
        '<div class="archive-cards">' + entry.cards.map(function (c) {
          var card = cardById[c.cardId];
          return esc(c.position) + "：" + esc(card ? card.nameJa : c.cardId) + (c.reversed ? "（逆）" : "");
        }).join("　") + "</div>" +
        '<div class="actions"><button type="button" data-act="view">この結果を見る</button>' +
        '<button type="button" data-act="delete">削除</button></div>';
      div.querySelector('[data-act="view"]').addEventListener("click", function () { restoreEntry(entry); });
      div.querySelector('[data-act="delete"]').addEventListener("click", function () {
        storeArchive(loadArchive().filter(function (e) { return e.id !== entry.id; }));
        renderArchive();
      });
      box.appendChild(div);
    });
  }
  function restoreEntry(entry) {
    var spread = SPREADS.filter(function (s) { return s.id === entry.spreadId; })[0] ||
      { id: entry.spreadId, category: entry.category, name: entry.spreadName, layout: entry.layout,
        positions: entry.cards.map(function (c) { return c.position; }) };
    current = {
      spread: spread,
      question: entry.question || "",
      drawn: entry.cards.map(function (c) {
        return { position: c.position, card: cardById[c.cardId], reversed: c.reversed };
      }).filter(function (d) { return d.card; }),
      reading: entry.reading,
      provider: entry.provider,
      tone: entry.tone
    };
    els["tone-slider"].value = entry.tone;
    updateToneDisplay();
    showResult(false);
    els["ai-reading"].textContent = entry.reading;
    els["ai-status"].textContent = "アーカイブから表示しています（テイスト " + entry.tone + "）。";
    switchTab("reading");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------- 画面遷移・イベント ---------- */
  function showResult(animate) {
    els["result"].classList.remove("hidden");
    els["result-title"].textContent = current.spread.name;
    els["result-question"].textContent = current.question ? "質問：" + current.question : "";
    renderBoard(current.spread, current.drawn, animate);
  }
  function switchTab(which) {
    var reading = which === "reading";
    els["view-reading"].classList.toggle("hidden", !reading);
    els["view-archive"].classList.toggle("hidden", reading);
    els["tab-reading"].classList.toggle("active", reading);
    els["tab-archive"].classList.toggle("active", !reading);
    if (!reading) renderArchive();
  }
  function updateToneDisplay() {
    var t = parseInt(els["tone-slider"].value, 10);
    els["tone-output"].textContent = t;
    els["tone-word"].textContent = toneLabel(t);
  }
  els["tab-reading"].addEventListener("click", function () { switchTab("reading"); });
  els["tab-archive"].addEventListener("click", function () { switchTab("archive"); });
  els["spread-search"].addEventListener("input", function () { renderSpreadOptions(); });
  els["question-input"].addEventListener("input", function () {
    els["question-count"].textContent = els["question-input"].value.length + " / 300";
  });
  els["tone-slider"].addEventListener("input", updateToneDisplay);
  els["draw-button"].addEventListener("click", function () {
    var spread = selectedSpread();
    if (!spread) return;
    current = {
      spread: spread,
      question: els["question-input"].value.trim().slice(0, 300),
      drawn: drawCards(spread),
      reading: null, provider: null, tone: parseInt(els["tone-slider"].value, 10)
    };
    showResult(true);
    els["result"].scrollIntoView({ behavior: "smooth", block: "start" });
    requestReading();
  });
  els["reread-button"].addEventListener("click", requestReading);
  els["copy-button"].addEventListener("click", function () {
    if (!current) return;
    var text = "【" + current.spread.name + "】" + (current.question ? "\n質問：" + current.question : "") + "\n" +
      current.drawn.map(function (d) {
        return d.position + "：" + d.card.nameJa + (d.reversed ? "（逆位置）" : "（正位置）");
      }).join("\n") + "\n\n" + (current.reading || "");
    function done() { els["copy-button"].textContent = "コピーしました"; setTimeout(function () { els["copy-button"].textContent = "結果をコピー"; }, 1800); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { window.prompt("コピーしてください", text); });
    } else {
      window.prompt("コピーしてください", text);
    }
  });
  els["archive-clear"].addEventListener("click", function () {
    if (window.confirm("アーカイブをすべて削除しますか？")) {
      storeArchive([]);
      renderArchive();
    }
  });

  initCategories();
  renderSpreadOptions(); // 初期状態で先頭スプレッドが選択され、配置が表示される
  updateToneDisplay();
})();
