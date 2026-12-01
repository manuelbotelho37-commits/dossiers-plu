{
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = u => (typeof u === "string" && /^https:\/\//.test(u)) ? u : "";
const CARTO = "https://apicarto.ign.fr/api";
if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

/* ---------- les cases (noms choisis par Manu, gardés sur le téléphone) ---------- */
function lesCases() {
  const base = (typeof NOMS_CASES !== "undefined" ? NOMS_CASES : []);
  let perso = []; try { perso = JSON.parse(localStorage.getItem("plu-cases-v1")) || []; } catch (e) {}
  // 30/11 : la case « Degrés de la toiture, nature… » est coupée en deux (nature/matériaux puis pente)
  const i4 = perso.findIndex(n => /degr[ée]s? de la toiture.*nature/i.test(n || ""));
  if (perso.length && !perso.some(n => /puisard/i.test(n || ""))) { const ip = perso.findIndex(n => /eaux de pluie|pluvia/i.test(n || "")); if (ip >= 0) { perso.splice(ip + 1, 0, "Puisard : oui ou non (infiltration ou raccordement au réseau)"); try { localStorage.setItem("plu-cases-v1", JSON.stringify(perso)); } catch (e) {} } }
  if (i4 >= 0) { perso.splice(i4, 1, "Nature de la toiture, forme et matériaux", "Degré de pente de la toiture"); try { localStorage.setItem("plu-cases-v1", JSON.stringify(perso)); } catch (e) {} }
  const noms = [];
  for (let i = 0; i < Math.max(10, base.length, perso.length); i++) noms.push(perso[i] || base[i] || "");
  const pris = new Set();
  return noms.map((t, i) => {
    const low = (t || "").toLowerCase();
    if (/abf|monument|historique|architecte/.test(low)) return { k: "abf", t, auto: "abf" };
    if (/risque|argile|inondation|sismi/.test(low)) return { k: "risq", t, auto: "risques" };
    const th = themeDe({ t });
    const modele = (th && CASES.find(c => c.k === th)) || CASES.find(c => !c.auto && (low.includes(c.t.toLowerCase().split(" ")[0]) || c.mots.some(m => low.includes(m))));
    const mots = [...new Set([...(modele ? modele.mots : []), ...low.split(/[^a-zà-ÿ²°]+/).filter(w => w.length > 3)])];
    let k = th && !pris.has(th) ? th : "c" + i; pris.add(k);   // clé stable : la case garde ses données si on en ajoute une avant
    return { k, t, mots, art: modele ? modele.art : 0 };
  });
}

/* ---------- presse-papiers dans l'appli du téléphone (APK) ---------- */
async function collerAppli(surImage, surTexte) {
  if (!window.AndroidClip) return false;
  try {
    const img = AndroidClip.image();
    if (img) { const b = await (await fetch(img)).blob(); await surImage(b); return true; }
    const t = AndroidClip.text();
    if (t) { surTexte(t); return true; }
  } catch (e) {}
  return false;
}

/* ---------- stockage sur le téléphone ---------- */
const LS = "plu-dossiers-v1";
const load = () => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch (e) { return []; } };
const store = a => {
  try { localStorage.setItem(LS, JSON.stringify(a)); return; } catch (e) {}
  for (let k = a.length - 1; k > 0; k--) if (a[k].caps && a[k].caps.length) {   // mémoire pleine : on retire les captures des plus anciens dossiers
    a[k].caps = [];
    try { localStorage.setItem(LS, JSON.stringify(a)); alertErr("Mémoire pleine : j'ai retiré les captures des plus anciens dossiers."); return; } catch (e) {}
  }
  alertErr("Mémoire du téléphone pleine ou bloquée.");
};
const getD = id => load().find(d => d.id === id);
const saveD = d => { const a = load(); const i = a.findIndex(x => x.id === d.id); if (i < 0) a.unshift(d); else a[i] = d; store(a); };
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
function alertErr(m) { $("err").textContent = m; }

/* ---------- appels aux services publics ---------- */
async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const geomParam = g => "geom=" + encodeURIComponent(JSON.stringify(g));
async function geocode(q, limit = 5) {
  const u = "https://data.geopf.fr/geocodage/search?limit=" + limit + "&q=" + encodeURIComponent(q);
  try { return (await getJSON(u)).features || []; }
  catch (e) { return (await getJSON("https://api-adresse.data.gouv.fr/search/?limit=" + limit + "&q=" + encodeURIComponent(q))).features || []; }
}
function centroid(geom) {
  let ring = geom.type === "MultiPolygon" ? geom.coordinates[0][0] : geom.type === "Polygon" ? geom.coordinates[0] : null;
  if (!ring) return geom.coordinates;
  let x = 0, y = 0; ring.forEach(p => { x += p[0]; y += p[1]; });
  return [x / ring.length, y / ring.length];
}

/* ---------- autocomplétion de l'adresse ---------- */
let sugT, chosen = null;
$("adr").addEventListener("input", () => {
  chosen = null; clearTimeout(sugT);
  const q = $("adr").value.trim();
  if (q.length < 4) { $("sugg").hidden = true; return; }
  sugT = setTimeout(async () => {
    try {
      const f = await geocode(q, 5);
      $("sugg").innerHTML = f.map((x, i) => `<li tabindex="0" data-i="${i}">${esc(x.properties.label)}</li>`).join("");
      $("sugg").hidden = !f.length; $("sugg")._f = f;
    } catch (e) { $("sugg").hidden = true; }
  }, 300);
});
$("sugg").addEventListener("click", e => {
  const li = e.target.closest("li"); if (!li) return;
  chosen = $("sugg")._f[+li.dataset.i];
  $("adr").value = chosen.properties.label; $("sugg").hidden = true;
});

/* ---------- liste des dossiers ---------- */
function renderList() {
  const a = load();
  $("preview").innerHTML = lesCases().map((c, i) => `<li class="case"><div class="ch"><input class="nom" data-i="${i}" value="${esc(c.t)}" placeholder="Écris ici le nom de la case" aria-label="Nom de la case ${i + 1}" enterkeyhint="done"></div><div class="body">&nbsp;</div></li>`).join("");
  $("hist").hidden = !a.length;
  const q = sansAcc($("cherche").value.trim());
  const vus = q ? a.filter(d => q.split(/\s+/).every(m => texteDossier(d).includes(m))) : a;
  $("dl").innerHTML = vus.length ? vus.map(ligneDossier).join("")
    : `<li style="cursor:default"><span>${q ? "Aucun dossier ne correspond à ta recherche." : "Aucun dossier pour l'instant. Tape une adresse ci-dessus."}</span></li>`;
  $("ver").textContent = "Version " + APP_VERSION + " · " + a.length + " dossier(s) enregistré(s) sur ce téléphone, sans compte.";
}
$("preview").addEventListener("input", e => {
  const i = e.target.dataset.i; if (i == null) return;
  const n = lesCases().map(c => c.t); n[+i] = e.target.value;
  try { localStorage.setItem("plu-cases-v1", JSON.stringify(n)); } catch (err) {}
});
function texteDossier(d) { return sansAcc([d.client, d.lotis, d.adresse, d.titre, d.lot && "lot " + d.lot, d.sec, d.num, d.parcelle && d.parcelle.section + " " + d.parcelle.numero, d.zone?.libelle, d.colle].filter(Boolean).join(" ")); }
function ligneDossier(d) {
  return `<li data-id="${esc(d.id)}"><span>${d.client ? `<b>${esc(d.client)}</b><br>` : ""}${d.lotis ? `<span class="lt">${esc(d.lotis)}${d.lot ? " · lot " + esc(d.lot) : ""}</span><br>` : ""}<span class="z">${esc(d.zone?.libelle || "")}</span>${esc(d.client || d.lotis ? d.adresse + (d.parcelle ? " · " + d.parcelle.section + " " + d.parcelle.numero : "") : d.titre)}</span><small>${esc(d.date)}</small></li>`;
}
/* dossiers déjà faits au même endroit, sur le même lotissement ou pour le même client */
function memes(info, sauf) {
  const ad = sansAcc(info.adresse || "").replace(/[^a-z0-9]+/g, " ").trim(), lo = sansAcc(info.lotis || "").trim(), cl = sansAcc(info.client || "").trim();
  const sec = (info.sec || "").toUpperCase(), num = (info.num || "").replace(/^0+/, "");
  return load().filter(d => d.id !== sauf).map(d => {
    const why = [];
    const pa = d.parcelle ? { s: d.parcelle.section, n: String(d.parcelle.numero).replace(/^0+/, "") } : { s: (d.sec || "").toUpperCase(), n: (d.num || "").replace(/^0+/, "") };
    if (sec && num && pa.s === sec && pa.n === num && (!info.insee || !d.insee || d.insee === info.insee)) why.push("même parcelle");
    const dad = sansAcc(d.adresse || "").replace(/[^a-z0-9]+/g, " ").trim();
    if (ad.length > 6 && dad && (dad === ad || dad.startsWith(ad) || ad.startsWith(dad))) why.push("même adresse");
    if (lo.length > 2 && d.lotis && sansAcc(d.lotis).includes(lo)) why.push("même lotissement");
    if (cl.length > 2 && d.client && sansAcc(d.client).includes(cl)) why.push("même client");
    return why.length ? { d, why } : null;
  }).filter(Boolean);
}
function majDeja() {
  const m = memes({ adresse: $("adr").value, lotis: $("lotis").value, client: $("client").value, sec: $("sec").value, num: $("num").value });
  $("deja").hidden = !m.length;
  $("deja").innerHTML = m.length ? `<b>Déjà fait :</b>` + m.slice(0, 4).map(x => `<a href="#d=${esc(x.d.id)}">${esc(x.d.client || x.d.lotis || x.d.titre)} <small>(${esc(x.why.join(", "))}, le ${esc(x.d.date)})</small></a>`).join("") : "";
}
["adr", "lotis", "client", "sec", "num"].forEach(id => $(id).addEventListener("input", majDeja));
$("cherche").addEventListener("input", renderList);
$("dl").addEventListener("click", e => { const li = e.target.closest("li[data-id]"); if (li) location.hash = "d=" + li.dataset.id; });

/* ---------- navigation ---------- */
function route() {
  const m = location.hash.match(/^#d=([\w-]+)/);
  const d = m && getD(m[1]);
  $("v-list").hidden = !!d; $("v-dos").hidden = !d; $("back").hidden = !d;
  if (d) { renderDos(d); remplirComplete(d); } else renderList();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);
$("back").addEventListener("click", () => { location.hash = ""; });

/* ---------- case « Coller » : plan de vente / lotissement ---------- */
function analyser(t) {
  const r = {}; const txt = (t || "").replace(/\u00a0/g, " ");
  let m = txt.match(/(?:section|cadastr[a-zà-ÿ]*|parcelles?|r[ée]f[ée]rences?\s+cadastrales?)\s*[:\-]?\s*(?:section\s*)?([A-Z]{1,2})\s*(?:n[°ºo]\.?|num[ée]ro)?\s*(\d{1,4})\b/i);
  if (!m) m = txt.match(/\b(0?[A-Z]{1,2})\s*n[°º]\s*(\d{1,4})\b/);
  if (m) { r.sec = m[1].toUpperCase(); r.num = m[2]; }
  const voie = txt.match(/(?<!n[°º]\s{0,2})\b(\d{1,4}\s*(?:bis|ter)?\s*,?\s*(?:rue|avenue|av\.|all[ée]e|chemin|impasse|route|boulevard|bd|place|square|quai|cours|r[ée]sidence|clos|hameau|lieu[- ]dit|lotissement)\b[^\n,;]{2,60})/i)
    || txt.match(/\b((?:rue|avenue|all[ée]e|chemin|impasse|route|lieu[- ]dit|hameau)\s+[^\n,;]{2,60})/i);
  const cp = txt.match(/\b(\d{5})\s+([A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’ -]{1,40})/);
  const com = txt.match(/commune\s+(?:de|d['’])\s*([A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’-]+(?:[ -][A-Za-zÀ-ÿ'’-]+){0,4})/i);
  let ville = cp ? cp[1] + " " + cp[2].trim() : (com ? com[1].trim() : "");
  let adr = voie ? voie[1].replace(/\s+/g, " ").trim() : "";
  if (adr && ville && !adr.includes(ville)) adr += ", " + ville; else if (!adr) adr = ville;
  if (adr) r.adr = adr;
  const lz = txt.match(/lotissement\s*(?:[:«"]\s*)?((?:(?:les|le|la|l['’]|de|du|des)\s*)?[A-ZÀ-Ý][^\n,;()«»"]{1,45})/i);
  if (lz) r.lotis = lz[1].replace(/\s+[-–].*$/, "").trim();
  const lot = txt.match(/\blot\s*(?:n[°º]\s*)?(\d+[A-Z]?)\b/i); if (lot) r.lot = lot[1];
  const surf = txt.match(/(\d[\d .]*(?:,\d+)?)\s*m(?:²|2|\?|³)(?![a-z0-9])/i); if (surf) r.surf = surf[1].replace(/\s/g, "");
  return r;
}
function appliquerColle() {
  const liens = $("colle").value.match(/https?:\/\/\S+\.(?:jpe?g|png|webp|gif|avif)(?:\?\S*)?/gi) || [];
  if (liens.length) {   // le téléphone a collé le lien de l'image : on affiche l'image elle-même
    let t = $("colle").value; liens.forEach(l => { t = t.replace(l, ""); ajouterLien(l); });
    $("colle").value = t.trim();
  }
  const seul = $("colle").value.trim();
  if (/^https?:\/\/\S+$/i.test(seul)) {   // un lien sans extension : on essaie de l'afficher comme image
    const im = new Image(); im.referrerPolicy = "no-referrer";
    im.onload = () => { if ($("colle").value.trim() === seul) { $("colle").value = ""; ajouterLien(seul); appliquerColle(); } };
    im.onerror = () => { $("trouve").hidden = false; $("trouve").textContent = "Ce lien n'est pas une image. Fais une capture d'écran de la page, puis appuie sur le bouton Capture d'écran."; };
    im.src = seul;
    return;
  }
  const r = analyser($("colle").value), bits = [];
  if (r.adr) { $("adr").value = r.adr; chosen = null; bits.push("adresse"); }
  if (r.sec) { $("sec").value = r.sec; $("num").value = r.num; bits.push("parcelle " + r.sec + " " + r.num); }
  if (r.lotis && !$("lotis").value.trim()) { $("lotis").value = r.lotis; bits.push("lotissement " + r.lotis); }
  if (r.lot) bits.push("lot " + r.lot);
  if (r.surf) bits.push(r.surf + " m²");
  majDeja();
  $("trouve").hidden = !$("colle").value.trim() && !caps.length;
  $("trouve").textContent = bits.length ? "Trouvé : " + bits.join(" · ") + ". Vérifie ci-dessous puis appuie sur Créer le dossier." : "Je n'ai rien reconnu : tape l'adresse ci-dessous.";
}
/* captures d'écran : réduites, gardées dans le dossier et lues (OCR) */
let caps = [], ocrEnCours = 0;
function majEffacer() { $("effacer").hidden = !($("colle").value.trim() || caps.length); }
function renderCaps() {
  $("caps").innerHTML = caps.map((c, i) => `<figure><img src="${c}" alt="Capture ${i + 1}" referrerpolicy="no-referrer"><button type="button" data-x="${i}" aria-label="Enlever">×</button></figure>`).join("");
  majEffacer();
}
$("caps").addEventListener("click", e => { const b = e.target.closest("[data-x]"); if (b) { caps.splice(+b.dataset.x, 1); renderCaps(); } });
function reduire(blob) {
  return new Promise((ok, ko) => {
    const img = new Image(), u = URL.createObjectURL(blob);
    img.onload = () => {
      const k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      ok(c.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => ko(new Error("Image illisible"));
    img.src = u;
  });
}
let tessP = null;
function chargerTess() {
  if (window.Tesseract) return Promise.resolve();
  return tessP || (tessP = new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
    s.onload = ok; s.onerror = () => { tessP = null; ko(new Error("Lecteur de texte injoignable")); };
    document.head.appendChild(s);
  }));
}
async function ajouterCapture(blob) {
  let url; try { url = await reduire(blob); } catch (e) { return; }
  caps.push(url); renderCaps();
  ocrEnCours++; $("trouve").hidden = false; $("trouve").textContent = "Je lis la capture d'écran… (quelques secondes)";
  try {
    await chargerTess();
    const r = await Tesseract.recognize(url, "fra");
    const t = (r.data.text || "").trim();
    if (t) $("colle").value = ($("colle").value.trim() ? $("colle").value.trim() + "\n\n" : "") + t;
  } catch (e) { $("trouve").textContent = "Image ajoutée dans la case. Je n'ai pas pu lire son texte : tape l'adresse ci-dessous si besoin."; ocrEnCours--; return; }
  ocrEnCours--; if (!ocrEnCours) appliquerColle();
}
function ajouterLien(l) {
  if (caps.includes(l)) return;
  caps.push(l); renderCaps();
  fetch(l, { mode: "cors" }).then(r => r.ok ? r.blob() : Promise.reject()).then(b => {   // si le site le permet, on lit aussi le texte de l'image
    const i = caps.indexOf(l); if (i >= 0) { caps.splice(i, 1); renderCaps(); } ajouterCapture(b);
  }).catch(() => {});
}
async function lirePartage() {
  if (!/partage=1/.test(location.search) || !("caches" in window)) return;
  history.replaceState(null, "", location.pathname + location.hash);
  try {
    const c = await caches.open("plu-partage");
    for (const req of await c.keys()) {
      const r = await c.match(req);
      if (/partage-txt$/.test(req.url)) { const t = await r.text(); $("colle").value = ($("colle").value.trim() ? $("colle").value.trim() + "\n\n" : "") + t; appliquerColle(); }
      else await ajouterCapture(await r.blob());
      await c.delete(req);
    }
  } catch (e) {}
  majEffacer();
}
lirePartage();
$("capfile").addEventListener("change", async e => { for (const f of [...e.target.files]) await ajouterCapture(f); e.target.value = ""; });
$("colle").addEventListener("paste", e => {
  const imgs = [...(e.clipboardData && e.clipboardData.items || [])].filter(x => x.type.startsWith("image/"));
  if (imgs.length) { e.preventDefault(); imgs.forEach(x => ajouterCapture(x.getAsFile())); }
});
$("colle").addEventListener("input", () => { appliquerColle(); majEffacer(); });
$("paste").addEventListener("click", async () => {
  if (await collerAppli(ajouterCapture, t => { $("colle").value = ($("colle").value.trim() ? $("colle").value.trim() + "\n\n" : "") + t; appliquerColle(); majEffacer(); })) return;
  try {
    if (navigator.clipboard.read) {
      let image = false;
      for (const it of await navigator.clipboard.read()) {
        const ty = it.types.find(x => x.startsWith("image/"));
        if (ty) { image = true; await ajouterCapture(await it.getType(ty)); }
      }
      if (image) return;
    }
  } catch (e) {}
  try { const t = await navigator.clipboard.readText(); if (t) { $("colle").value = ($("colle").value.trim() ? $("colle").value.trim() + "\n\n" : "") + t; appliquerColle(); majEffacer(); return; } } catch (e) {}
  $("colle").focus();
});
function viderColle() { $("colle").value = ""; caps = []; renderCaps(); $("trouve").hidden = true; }
$("effacer").addEventListener("click", viderColle);

/* ---------- création d'un dossier ---------- */
$("f").addEventListener("submit", async e => {
  e.preventDefault(); alertErr("");
  const q = $("adr").value.trim(), sec = $("sec").value.trim().toUpperCase(), num = $("num").value.trim();
  if (!q) { alertErr("Tape au moins l'adresse ou le nom de la commune."); return; }
  $("go").disabled = true; $("go").textContent = "Recherche de l'adresse…";
  try {
    const f = chosen || (await geocode(q, 1))[0];
    if (!f) throw new Error("Adresse introuvable. Essaie avec le nom de la commune.");
    const d = { id: Date.now().toString(36), titre: f.properties.label, adresse: f.properties.label, insee: f.properties.citycode,
      pt: f.geometry.coordinates, sec, num, date: new Date().toLocaleDateString("fr-FR"), cases: {}, steps: [],
      colle: $("colle").value.trim(), lot: analyser($("colle").value).lot || "", caps: caps.slice(),
      client: $("client").value.trim(), lotis: $("lotis").value.trim() };
    if (d.client || d.lotis) d.titre = [d.client, d.lotis].filter(Boolean).join(" · ") + " — " + d.adresse;
    saveD(d); location.hash = "d=" + d.id;
    $("adr").value = ""; $("sec").value = ""; $("num").value = ""; $("client").value = ""; $("lotis").value = ""; $("deja").hidden = true; chosen = null; viderColle();
    remplir(d);
  } catch (err) { alertErr(err.message || "Recherche impossible. Vérifie la connexion."); }
  $("go").disabled = false; $("go").textContent = "Créer le dossier";
});

function step(d, txt, cls) { d.steps.push({ txt, cls }); saveD(d); if (location.hash === "#d=" + d.id) renderDos(d); return d.steps.length - 1; }
function stepSet(d, i, txt, cls) { d.steps[i] = { txt, cls }; saveD(d); if (location.hash === "#d=" + d.id) renderDos(d); }

let geomParcelle = null;
function changerZone(d, x) {
  const { pct, ...fz } = x; d.zone = fz; d.zoneForcee = fz.libelle; d.zonePages = null; delete d.verif;
  Object.keys(d.cases || {}).forEach(k => { if (k === "abf" || k === "risq") return; const c = d.cases[k]; if (c.cites && !c.edit) { delete d.cases[k]; if (c.mine) d.cases[k] = { mine: c.mine }; } });
  d.steps = (d.steps || []).filter(s => !/^(R[èe]glement|Zone |Le document coll)/.test(s.txt)); d.steps.push({ txt: "Zone choisie par toi : " + fz.libelle, cls: "ok" });
  saveD(d); renderDos(d); window.scrollTo(0, 0); lireReglement(d);
}
function choixZones(d) {
  const l = (d.zones && d.zones[0] && d.zones[0].libelle ? d.zones.slice() : []);
  (d.zonesProches || []).forEach(z => { if (!l.some(x => x.libelle === z.libelle)) l.push(z); });
  if (d.zone && !l.some(x => x.libelle === d.zone.libelle)) l.unshift(d.zone);
  return l;
}
const ficheZone = z => ({ libelle: z.libelle, libelong: z.libelong, typezone: z.typezone, urlfic: safeUrl(z.urlfic), docId: z.gpu_doc_id, partition: z.partition, datappro: z.datappro });
function dansPoly(pt, poly) {   // poly = [anneau extérieur, trous…]
  const inRing = r => { let c = false; for (let i = 0, k = r.length - 1; i < r.length; k = i++) { const [xi, yi] = r[i], [xk, yk] = r[k]; if ((yi > pt[1]) !== (yk > pt[1]) && pt[0] < (xk - xi) * (pt[1] - yi) / (yk - yi) + xi) c = !c; } return c; };
  return inRing(poly[0]) && !poly.slice(1).some(inRing);
}
const polys = g => !g ? [] : g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
function partsZones(parc, feats) {
  const P = polys(parc), pts = P.flat(2); if (!pts.length) return [];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), N = 40;
  const cpt = new Map(); let tot = 0;
  for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) {
    const pt = [x0 + (x1 - x0) * (i + .5) / N, y0 + (y1 - y0) * (k + .5) / N];
    if (!P.some(q => dansPoly(pt, q))) continue; tot++;
    const f = feats.find(f => polys(f.geometry).some(q => dansPoly(pt, q)));
    if (f) cpt.set(f, (cpt.get(f) || 0) + 1);
  }
  const par = new Map();   // regroupe par nom de zone
  cpt.forEach((n, f) => { const l = f.properties.libelle; const o = par.get(l) || { p: f.properties, n: 0 }; o.n += n; par.set(l, o); });
  return [...par.values()].filter(x => x.n).sort((a, b) => b.n - a.n).map(x => ({ p: x.p, pct: Math.max(1, Math.round(100 * x.n / (tot || 1))) }));
}
async function remplir(d) {
  enCours[d.id] = 1; try { await remplir0(d); } finally { delete enCours[d.id]; }
}
async function remplir0(d) {
  geomParcelle = null;
  d.steps = [];
  step(d, "Adresse : " + d.adresse, "ok");
  // 1. Parcelle
  let s = step(d, "Recherche de la parcelle…", "run");
  try {
    let url;
    if (d.sec && d.num) url = `${CARTO}/cadastre/parcelle?code_insee=${d.insee}&section=${encodeURIComponent(d.sec.padStart(2, "0"))}&numero=${encodeURIComponent(d.num.padStart(4, "0"))}`;
    else url = `${CARTO}/cadastre/parcelle?${geomParam({ type: "Point", coordinates: d.pt })}`;
    const p = (await getJSON(url)).features?.[0];
    if (p) {
      const pr = p.properties;
      d.parcelle = { section: pr.section, numero: pr.numero, surface: pr.contenance, idu: pr.idu };
      d.pt = centroid(p.geometry); geomParcelle = p.geometry;
      d.titre = (d.client || d.lotis ? [d.client, d.lotis].filter(Boolean).join(" · ") + " — " : "") + d.adresse + " · " + pr.section + " " + pr.numero;
      stepSet(d, s, `Parcelle : section ${pr.section} n° ${pr.numero}` + (pr.contenance ? ` · ${pr.contenance} m²` : ""), "ok");
    } else stepSet(d, s, "Parcelle non trouvée à ce point (on continue avec l'adresse)", "ko");
  } catch (e) { stepSet(d, s, "Cadastre injoignable (on continue avec l'adresse)", "ko"); }

  const G = geomParam({ type: "Point", coordinates: d.pt });
  d.methode = d.parcelle ? `Zone lue sur la carte du Géoportail de l'urbanisme, sur la parcelle ${d.parcelle.section} ${d.parcelle.numero}` + (d.sec && d.num ? " (section et n° tapés)" : " (parcelle trouvée sous l'adresse)") : "Zone lue sur la carte du Géoportail de l'urbanisme, au point de l'adresse";
  // 2. Zone et document
  s = step(d, "Recherche de la zone du PLU…", "run");
  try {
    let z = (await getJSON(`${CARTO}/gpu/zone-urba?${G}`)).features?.[0]?.properties;
    d.zones = null;
    if (geomParcelle) try {   // une grande parcelle peut toucher plusieurs zones : on prend celle qui en couvre le plus
      const rond = c => Array.isArray(c[0]) ? c.map(rond) : c.map(x => Math.round(x * 1e6) / 1e6);
      const all = (await getJSON(`${CARTO}/gpu/zone-urba?${geomParam({ type: geomParcelle.type, coordinates: rond(geomParcelle.coordinates) })}`)).features || [];
      if (all.length > 1) {
        const parts = partsZones(geomParcelle, all);
        if (parts.length > 1) {
          d.zones = parts.map(x => ({ ...ficheZone(x.p), pct: x.pct }));
          z = parts[0].p;
        }
      }
    } catch (e) {}
    if (z && d.zoneForcee && d.zoneForcee !== z.libelle) z = { ...z, libelle: d.zoneForcee, libelong: "" };
    if (z) {
      d.zone = ficheZone(z);
      stepSet(d, s, `Zone ${z.libelle}` + (z.libelong ? ` : ${z.libelong}` : ""), "ok");
      // zones voisines (≈ 250 m autour) : pour pouvoir choisir si le point n'est pas sur le bon terrain
      try {
        const [x, y] = d.pt, dx = 0.0034, dy = 0.0023;
        const sq = { type: "Polygon", coordinates: [[[x - dx, y - dy], [x + dx, y - dy], [x + dx, y + dy], [x - dx, y + dy], [x - dx, y - dy]].map(c => c.map(v => Math.round(v * 1e6) / 1e6))] };
        const near = (await getJSON(`${CARTO}/gpu/zone-urba?${geomParam(sq)}`)).features || [];
        const vus = new Set(), lst = [];
        near.forEach(f => { const l = f.properties.libelle; if (l && !vus.has(l)) { vus.add(l); lst.push(ficheZone(f.properties)); } });
        d.zonesProches = lst;
        // si le texte collé ou les captures citent une de ces zones, on la prend
        const txt = d.colle || "";
        const citees = lst.filter(zz => new RegExp(`\\bzone\\s+(?:class[ée]e\\s+)?${zz.libelle.replace(/[^\w]/g, "")}\\b`, "i").test(txt));
        const citee = citees.length === 1 && citees[0].libelle !== z.libelle ? citees[0] : null;   // une seule zone citée, sinon on ne devine pas
        if (citee && !d.zoneForcee && !(d.zones && d.zones.some(q => q.libelle === z.libelle && q.pct > 60))) {
          step(d, `Le document collé parle de la zone ${citee.libelle} : je prends ${citee.libelle} au lieu de ${z.libelle}.`, "ok");
          d.zone = citee; z = { libelle: citee.libelle };
        }
      } catch (e) {}
      if (d.zones) step(d, `La parcelle touche plusieurs zones : ${d.zones.map(x => x.libelle + " " + x.pct + " %").join(", ")}. J'ai pris ${z.libelle}, la plus grande.`, "ko");
    } else stepSet(d, s, "Aucune zone trouvée (commune au RNU ou en carte communale ?)", "ko");
  } catch (e) { stepSet(d, s, "Géoportail de l'urbanisme injoignable", "ko"); }
  try {
    const doc = (await getJSON(`${CARTO}/gpu/document?${G}`)).features?.[0]?.properties;
    if (doc) d.doc = { type: doc.du_type, titre: doc.grid_title, id: doc.id || d.zone?.docId, partition: doc.partition, date: doc.datappro || doc.approval_date || "" };
  } catch (e) {}

  // 3. Servitudes (ABF) et risques
  await autos(d);
  saveD(d);

  // 4. Règlement
  await lireReglement(d);
}

/* ABF (servitude AC1) et risques (Géorisques) : ne dépendent pas du règlement */
async function autos(d) {
  d.steps = (d.steps || []).filter(x => !/^(Servitudes|Recherche des servitudes|Risques|Recherche des risques)/.test(x.txt));
  const s = step(d, "Recherche des servitudes (ABF)…", "run");
  const G = geomParam({ type: "Point", coordinates: d.pt });
  try {
    const sup = (await getJSON(`${CARTO}/gpu/assiette-sup-s?${G}`)).features || [];
    const ac1 = sup.filter(x => /^ac1/i.test(x.properties.suptype || ""));
    d.cases.abf = ac1.length
      ? { v: "Oui : périmètre de monument historique", st: "f", cites: ac1.map(x => ({ ref: "Servitude AC1", q: x.properties.nomsuplitt || x.properties.nomass || "Monument historique" })) }
      : { v: "Non : aucune servitude AC1 trouvée", st: "f", cites: [] };
    d.servitudes = [...new Set(sup.map(x => (x.properties.suptype || "").toUpperCase()))].filter(Boolean);
    stepSet(d, s, "Servitudes : " + (d.servitudes.join(", ") || "aucune"), "ok");
  } catch (e) { d.cases.abf = { v: "", st: "v", cites: [] }; stepSet(d, s, "Servitudes injoignables, ABF à vérifier", "ko"); }
  const sr = step(d, "Recherche des risques (argiles)…", "run");
  try {
    const ll = d.pt[0] + "," + d.pt[1];
    const out = [];
    try { const r = await getJSON("https://www.georisques.gouv.fr/api/v1/rga?latlon=" + ll); if (r.exposition) out.push("Argiles : " + r.exposition.toLowerCase()); } catch (e) {}
    try {
      const r = await getJSON("https://www.georisques.gouv.fr/api/v1/gaspar/risques?latlon=" + ll);
      const det = r.data?.[0]?.risques_detail || [];
      det.forEach(x => x.libelle_risque_long && out.push(x.libelle_risque_long));
    } catch (e) {}
    const lien = `https://www.georisques.gouv.fr/mes-risques/connaitre-les-risques-pres-de-chez-moi/rapport2?form-commune=true&codeInsee=${encodeURIComponent(d.insee || "")}&lon=${d.pt[0]}&lat=${d.pt[1]}`;
    d.cases.risq = out.length ? { v: out[0], st: "f", note: out.slice(1).join(" · "), cites: [{ ref: "Géorisques (BRGM)", q: out.join(" · ") }] }
      : { v: "", st: "v", note: "Géorisques n'a pas répondu. Vérifie sur georisques.gouv.fr : " + lien, cites: [] };
    stepSet(d, sr, out.length ? "Risques : " + out[0] : "Risques : Géorisques n'a pas répondu, à vérifier", out.length ? "ok" : "ko");
  } catch (e) { stepSet(d, sr, "Risques : à vérifier", "ko"); }
  saveD(d);
}
/* ---------- lecture du règlement PDF ---------- */
async function trouverPdf(d) {
  if (d.zone?.urlfic) return d.zone.urlfic;
  const id = d.doc?.id || d.zone?.docId, part = d.doc?.partition || d.zone?.partition;
  if (!id) return "";
  try {
    const files = await getJSON(`https://www.geoportail-urbanisme.gouv.fr/api/document/${id}/files`);
    const f = (files || []).find(x => /r[eè]glement/i.test(x.name || x.title || "") && !/graphique|zonage|plan/i.test(x.name || x.title || "") && /\.pdf$/i.test(x.name || ""));
    if (f) return safeUrl(f.url) || `https://data.geopf.fr/annexes/gpu/documents/${part}/${id}/${f.name}`;
  } catch (e) {}
  return "";
}
/* vérifie que la zone retenue est bien celle du terrain (carte) et qu'elle a son chapitre dans le règlement */
async function verifierZone(d) {
  if (!d.zone?.libelle) return;
  if (!d.zonesProches && d.pt) try {
    const [x, y] = d.pt, dx = 0.0034, dy = 0.0023;
    const sq = { type: "Polygon", coordinates: [[[x - dx, y - dy], [x + dx, y - dy], [x + dx, y + dy], [x - dx, y + dy], [x - dx, y - dy]].map(c => c.map(v => Math.round(v * 1e6) / 1e6))] };
    const near = (await getJSON(`${CARTO}/gpu/zone-urba?${geomParam(sq)}`)).features || [];
    const vus = new Set(); d.zonesProches = [];
    near.forEach(f => { const l = f.properties.libelle; if (l && !vus.has(l)) { vus.add(l); d.zonesProches.push(ficheZone(f.properties)); } });
  } catch (e) {}
  const eq = (a, b) => (a || "").toLowerCase() === (b || "").toLowerCase();
  const offi = [...(d.zones || []), ...(d.zonesProches || [])].find(z => eq(z.libelle, d.zone.libelle));
  if (offi && offi.libelle !== d.zone.libelle) {   // « 1AUH » tapé -> « 1AUh » comme sur la carte
    (d.steps || []).forEach(s => { if (s.txt === "Zone choisie par toi : " + d.zone.libelle) s.txt = "Zone choisie par toi : " + offi.libelle; });
    d.zone.libelle = offi.libelle; if (d.zoneForcee) d.zoneForcee = offi.libelle;
  }
  const lib = d.zone.libelle;
  const surParcelle = d.zones && d.zones.find(z => eq(z.libelle, lib));
  const auto = !d.zoneForcee;   // zone lue sur la carte au point du terrain
  const proche = (d.zonesProches || []).some(z => eq(z.libelle, lib));
  const carteOk = auto || surParcelle;
  const reglOk = !!d.zonePages;
  const pp = reglOk ? ` (pages ${d.zonePages.de} à ${d.zonePages.a})` : "";
  if (auto && !d.parcelle && !surParcelle && reglOk) d.verif = { ok: "presque", txt: `⚠ À vérifier : la zone ${lib} est celle du point de l'adresse (souvent sur la rue), pas d'un terrain précis${pp}. Donne la section et le n° de parcelle du lot pour confirmer la zone.` };
  else if (carteOk && reglOk) d.verif = { ok: "oui", txt: `✓ Vérifié et conforme : zone ${lib} sur la carte du Géoportail${surParcelle ? ` (${surParcelle.pct} % de la parcelle)` : ""} et dans le règlement${pp}` };
  else if (proche && reglOk) d.verif = { ok: "presque", txt: `⚠ À vérifier : la zone ${lib} existe bien dans le règlement${pp} et juste à côté du terrain sur la carte, mais pas sur la parcelle ${d.parcelle ? d.parcelle.section + " " + d.parcelle.numero : ""} trouvée. Donne le n° de parcelle du lot pour confirmer.` };
  else if (!reglOk) d.verif = { ok: "non", txt: `✗ Non conforme : je ne trouve pas de chapitre « zone ${lib} » dans le règlement. Vérifie le nom de la zone.` };
  else d.verif = { ok: "non", txt: `✗ Non conforme : la zone ${lib} n'apparaît pas autour du terrain sur la carte du Géoportail.` };
  saveD(d);
}
const lecture = {}, verifEnCours = {}, enCours = {}, autosEnCours = {}, autosFait = {};   // id du dossier -> texte d'avancement de la lecture
function majLecture(id, t) {
  lecture[id] = t;
  document.querySelectorAll("#relire3").forEach(b => { if (location.hash === "#d=" + id) { b.disabled = !!t && !/✓|!/.test(t); b.textContent = t || "↻ Refaire la synthèse du PLU"; } });
}
async function lireReglement(d, data) {
  majLecture(d.id, "Lecture du règlement…");
  d.steps = (d.steps || []).filter(x => !/^(R[èe]glement|Lecture du r)/.test(x.txt));   // pas d'anciennes lignes de lecture
  const s = step(d, "Lecture du règlement…", "run");
  try {
    if (!window.pdfjsLib) throw new Error("lecteur PDF non chargé");
    if (!data) { d.pdf = safeUrl(d.pdf) || await trouverPdf(d); if (!d.pdf) throw new Error("règlement introuvable"); }
    const pdf = await pdfjsLib.getDocument(data ? { data } : { url: d.pdf }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      if (i % 5 === 1) majLecture(d.id, `Lecture du règlement… page ${i} sur ${pdf.numPages}`);
      const c = await (await pdf.getPage(i)).getTextContent();
      pages.push(texteDePage(c.items));
    }
    const n = extraire(d, pages);
    await verifierZone(d);
    majLecture(d.id, "✓ Synthèse refaite : " + n + " cases remplies");
    setTimeout(() => majLecture(d.id, ""), 6000);
    stepSet(d, s, `Règlement lu (${pdf.numPages} pages)${d.zonePages ? ` : zone ${d.zone?.libelle || ""} pages ${d.zonePages.de} à ${d.zonePages.a}` : ""}, ${n} cases pré-remplies à vérifier`, "ok");
  } catch (e) {
    majLecture(d.id, "! Lecture impossible : " + e.message);
    stepSet(d, s, "Règlement non lu automatiquement (" + e.message + "). Tu peux l'ouvrir, ou choisir le PDF enregistré sur le téléphone.", "ko");
  }
  saveD(d); if (location.hash === "#d=" + d.id) renderDos(d);
}

function extraire(d, pages) {
  const lib = d.zone?.libelle || "";
  const parent = (lib.match(/^\d*[A-Z]+/) || [lib])[0];
  if (!parent) return 0;
  const P = parent.replace(/[^\w]/g, "");
  const Z = "(?:zones?|Zones?|ZONES?)\\s+";
  const reArt = new RegExp(`\\b(article|art\\.?)\\s*${P}\\s*[-.]?\\s*\\d|\\b${P}\\s*[-–]\\s*article\\s*\\d`, "i");
  // 1) en-têtes de chapitre ou bandeau « Zone A » en haut des pages de la zone
  const NOMS = `(?:${[...new Set([lib.replace(/[^\w]/g, ""), P])].join("|")})`;
  const reTitre = new RegExp(`(dispositions\\s+applicables|r[eè]glement\\s+(de\\s+la|des|de)|chapitre|titre|caract[eè]re)[^\\n]{0,60}${Z}${NOMS}(?![-\\w])`, "i");
  const reBandeau = new RegExp(`${Z}${NOMS}(?![-\\w])`, "i");
  const tete = pages.map((t, i) => (reTitre.test(t) || reBandeau.test(t.slice(0, 160))) ? i : -1).filter(i => i >= 0);
  // 2) articles « A 6 », « Article A 7 »…
  const arts = pages.map((t, i) => reArt.test(t) ? i : -1).filter(i => i >= 0);
  const amas = l => { let best = [], cur = []; l.forEach(i => { if (cur.length && i - cur[cur.length - 1] > 3) cur = []; cur.push(i); if (cur.length > best.length) best = cur.slice(); }); return best; };
  let hits = amas(tete);
  if (hits.length < 2) hits = amas(arts);
  if (hits.length < 2) { const reZ = new RegExp(`${Z}${P}\\b`); hits = amas(pages.map((t, i) => reZ.test(t) ? i : -1).filter(i => i >= 0)); }
  const lo = hits.length ? hits[0] : 0;
  let hi = hits.length ? Math.min(hits[hits.length - 1], lo + 60) : pages.length - 1;
  // le chapitre continue jusqu'au début du chapitre d'une AUTRE zone (« ZONE AU », « Dispositions applicables à la zone 1AUe »)
  if (hits.length) {
    const memes = new Set([lib, P].map(z => z.toLowerCase().replace(/[^\w]/g, "")));
    const autreZone = t => { const m = [...t.slice(0, 1200).matchAll(/(?:^|\n)\s*ZONES?\s+([0-9]*[A-Z]{1,4}[a-z]{0,4})\s*(?:\n|$)|dispositions applicables (?:a|à|aux) (?:la |les )?zones?\s+([0-9]*[A-Z]{1,4}[a-z]{0,4})\b/gi)];
      return m.some(x => { const z = (x[1] || x[2] || "").toLowerCase(); return z && !memes.has(z); }); };
    let k = lo + 1; while (k < pages.length && k <= lo + 60 && !autreZone(pages[k])) k++;
    hi = Math.max(hi, k - 1);
  }
  d.zonePages = hits.length ? { de: lo + 1, a: hi + 1, total: pages.length } : null;
  const reLib = lib !== parent ? new RegExp(`\\b${lib.replace(/[^\w]/g, "")}\\b`) : null;
  const phrases = [];
  for (let i = lo; i <= hi; i++) pages[i].split(/(?<=[.;])\s+(?=[A-ZÀ-Ý«•\-])|\n\s*\n/).forEach(t => { t = t.replace(/\s+/g, " ").trim(); if (t.length > 30) phrases.push({ t, p: i + 1 }); });
  const texteZone = pages.slice(lo, hi + 1).join(" ");
  // dispositions communes (Titre I) : avant le premier chapitre de zone, sommaire exclu
  const lignesCommunes = [];
  const premZone = pages.findIndex((t, i) => i >= 2 && (t.match(/dispositions applicables (a|aux) (la |les )?zones?/gi) || []).length >= 1 && (t.match(/dispositions applicables (a|aux) (la |les )?zones?/gi) || []).length <= 3);
  for (let i = 0; i < (premZone > 0 ? premZone : 0); i++) { if ((pages[i].match(/dispositions applicables/gi) || []).length > 3) continue; pages[i].split("\n").forEach(l => { l = l.replace(/\s+/g, " ").trim(); if (l) lignesCommunes.push({ l, p: i + 1 }); }); }
  const lignes = [];
  for (let i = lo; i <= hi; i++) pages[i].split("\n").forEach(l => { l = l.replace(/\s+/g, " ").trim(); if (l) lignes.push({ l, p: i + 1 }); });
  let n = 0;
  lesCases().filter(c => !c.auto && c.t).forEach(c => {
    const th = themeDe(c);
    let b = SECTIONS[th] && sectionBloc(th, lignes, lib);
    // garde-fou : le texte du paragraphe doit vraiment parler du sujet de la case, sinon on ne l'affiche pas
    if (b && SUJET[th] && !SUJET[th].test(sansAcc(b.morceaux.map(m => m.t).join(" ").slice(0, 1500)))) b = null;
    let commun = false;
    if (!b && COMMUN[th] && lignesCommunes.length) {   // ex. eaux pluviales : règle écrite une fois pour toutes les zones (Titre I)
      b = sectionBloc(th, lignesCommunes, lib);
      if (b && SUJET[th] && !SUJET[th].test(sansAcc(b.morceaux.map(m => m.t).join(" ").slice(0, 1500)))) b = null;
      commun = !!b;
    }
    if (!b && MOT_STRICT[th] && !MOT_STRICT[th].test(sansAcc(texteZone))) {
      const old = d.cases[c.k] || {};
      const lieu = d.zonePages ? `pages ${d.zonePages.de} à ${d.zonePages.a}` : "pages de la zone";
      d.cases[c.k] = { v: old.edit ? old.v : `Non réglementé dans la zone ${lib}`, edit: old.edit, note: old.note, mine: old.mine, valide: old.valide && !old.edit && old.v === `Non réglementé dans la zone ${lib}`, syn: [], st: "v", cles: [],
        ctrl: { ok: true, l: [`✓ Aucun paragraphe sur ce sujet dans le chapitre de la zone ${lib} (${lieu}) : le mot « ${MOT_LIB[th]} » n'y apparaît pas`] },
        cites: [] };
      n++; return;
    }
    if (b) {   // on a trouvé le paragraphe du règlement qui traite ce sujet : on le lit en entier
      const sy = syntheseBloc(th, b.phrases, lib);
      const old = d.cases[c.k] || {};
      d.cases[c.k] = { valide: old.valide && (old.edit || old.v === sy.v), v: old.edit ? old.v : sy.v, edit: old.edit, note: old.note, mine: old.mine, syn: sy.lignes, st: "v",
        cites: b.morceaux.map(m => ({ ref: (m === b.morceaux[0] ? b.titre + " — " : "") + "page " + m.p, q: m.t })) };
      d.cases[c.k].ctrl = controle(sy, b, lib);
      if (commun) {
        d.cases[c.k].ctrl.l[0] = `✓ Le chapitre de la zone ${lib} n'en parle pas : règle des dispositions communes à toutes les zones (page ${b.p})`;
        d.cases[c.k].cites[0].ref = "Dispositions communes à toutes les zones — " + d.cases[c.k].cites[0].ref;
      }
      d.cases[c.k].cles = sy.cles || [];
      n++; return;
    }
    let ap = -1;
    if (c.art) { const r = new RegExp(`\\b(article|art\\.?)\\s*${P}\\s*[-.]?\\s*${c.art}\\b`, "i"); for (let i = lo; i <= hi; i++) if (r.test(pages[i])) { ap = i + 1; break; } }
    const sc = phrases.map(ph => {
      const low = sansAcc(ph.t);
      const k = c.mots.filter(m => low.includes(sansAcc(m))).length;
      if (!k) return null;
      let v = k * 2 + (reLib && reLib.test(ph.t) ? 4 : 0) + (ap > 0 && ph.p >= ap && ph.p <= ap + 2 ? 4 : 0) + (/\d/.test(ph.t) ? 1 : 0);
      return { ...ph, v };
    }).filter(Boolean).filter(x => !THEMES[themeDe(c)] || THEMES[themeDe(c)].test(sansAcc(x.t))).sort((a, b) => b.v - a.v).slice(0, 3);
    if (!sc.length) return;
    const sy = synthese(c, sc);
    if (SECTIONS[th]) sy.v = "Pas de paragraphe titré : lis le texte du PLU ci-dessous";   // jamais de chiffre deviné
    sc.sort((a, b) => a.p - b.p);
    const old = d.cases[c.k] || {};
    d.cases[c.k] = { v: old.edit ? old.v : sy.v, edit: old.edit, note: old.note, mine: old.mine, syn: sy.s, st: "v",
      ctrl: { ok: false, l: ["⚠ Pas de paragraphe titré pour ce sujet dans la zone : phrases trouvées par mots-clés, à relire"] },
      cites: sc.map(x => ({ ref: "Règlement, page " + x.p, q: x.t.length > 600 ? x.t.slice(0, 600) + " […]" : x.t })) };
    n++;
  });
  return n;
}

/* texte d'une page PDF : les morceaux collés sur la même ligne sont rejoints sans espace
   (sinon « Ouv e rtures », « interdite s », « brun - rouge ») */
function texteDePage(items) {
  let out = "", prev = null;
  items.forEach(it => {
    const x = it.transform ? it.transform[4] : 0, y = it.transform ? it.transform[5] : 0, fs = it.transform ? Math.abs(it.transform[3]) || 10 : 10;
    if (prev && !out.endsWith("\n")) {
      const memeLigne = Math.abs(y - prev.y) < fs * 0.5;
      const ecart = x - prev.fin;
      out += memeLigne && ecart < fs * 0.12 && ecart > -fs ? "" : " ";
    }
    out += it.str;
    if (it.hasEOL) out += "\n";
    prev = { y, fin: x + (it.width || 0) };
  });
  return out.replace(/[ \t]+/g, " ").replace(/([a-zà-ÿ]) - ([a-zà-ÿ])/g, "$1-$2");
}
function surligner(h, cles) {
  const zones = [];
  (cles || []).forEach(c => {
    const mots = esc(c).replace(/[\s•▪●.;,:]+$/, "").split(/[\s•▪●]+/).filter(Boolean);
    if (mots.length < 3) return;
    const re = new RegExp(mots.map(m => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s•▪●]+"), "g");
    let m; while ((m = re.exec(h))) zones.push([m.index, m.index + m[0].length]);
  });
  zones.sort((a, b) => a[0] - b[0]);
  let out = "", pos = 0;
  zones.forEach(([a, b]) => { if (a < pos) return; out += h.slice(pos, a) + `<mark class="cle">${h.slice(a, b)}</mark>`; pos = b; });
  return out + h.slice(pos);
}
function grasNombres(h) { return h.replace(/(\d+(?:[.,]\d+)?\s?(?:m²|m|mètres?|%|°|cm))(?![\w²])/g, "<b>$1</b>"); }
/* contrôle automatique d'une case : la réponse doit se retrouver mot pour mot dans le texte de la bonne zone */
function controle(sy, b, lib) {
  const l = [], L = sansAcc(lib || "").replace(/\s/g, "");
  const tout = sansAcc(b.morceaux.map(m => m.t).join(" ")).replace(/\s+/g, "");
  const titre = sansAcc(b.titre).replace(/\s+/g, "");
  let ok = true;
  if (L && titre.includes(L)) l.push(`✓ Paragraphe de la zone ${lib} (page ${b.p})`);
  else l.push(`✓ Paragraphe trouvé dans les pages de la zone ${lib} (page ${b.p})`);
  if (sy.puis) {
    const ok2 = sy.puis.inf || sy.puis.res;
    l.push(ok2 ? `✓ Déduit du texte du PLU : ${[sy.puis.inf && "infiltration à la parcelle", sy.puis.res && "raccordement au réseau"].filter(Boolean).join(" et ")} ${sy.puis.inf && sy.puis.res ? "sont cités" : "est cité"}` : "✗ Ni infiltration ni réseau trouvés dans ce paragraphe : à relire");
    return { ok: ok2 && !(sy.puis.inf && sy.puis.res && !sy.puis.priorite), l };
  }
  const chiffres = (sy.v.match(/R\+\d+(\+\w+)?|\d+(?:[.,]\d+)?/gi) || []).map(x => sansAcc(x).replace(/\s/g, ""));
  if (chiffres.length) {
    const manque = chiffres.filter(x => !tout.includes(x) && !tout.includes(x.replace(",", ".")));
    if (manque.length) { ok = false; l.push(`✗ ${manque.join(", ")} introuvable tel quel dans le texte : à relire`); }
    else l.push(`✓ ${chiffres.length > 1 ? "Valeurs retrouvées" : "Valeur retrouvée"} mot pour mot dans le texte du PLU`);
  } else if (sy.v) l.push("✓ Règle recopiée du texte du PLU");
  else { ok = false; l.push("✗ Pas de règle claire trouvée : lis le texte du PLU"); }
  const autres = [...new Set((sansAcc(b.morceaux.map(m => m.t).join(" ")).match(new RegExp(L + "\\s?([a-z]{1,4})\\b", "g")) || []))].filter(x => x.replace(/\s/g, "") !== L);
  // la règle retenue dit elle-même « dans le reste de la zone 1AUh » / « hors secteur » : l'autre secteur est déjà écarté
  const ecarte = sy.src && /reste de la zone|hors (du |le )?(sous-)?secteur/.test(sansAcc(sy.src));
  if (L && autres.length && !ecarte) { ok = false; l.push(`⚠ Le paragraphe parle aussi du secteur ${autres.join(", ").toUpperCase().replace(/(\d?[A-Z]+)H/g, "$1h")} : vérifie que ton terrain n'y est pas`); }
  const gen = sy.lignes.filter(x => !/^Cas particulier/.test(x));
  if (sy.avert) { ok = false; l.push("⚠ " + sy.avert); }
  if (sy.clo) return { ok, l: l.concat(["✓ Hauteurs reprises une par une, selon le type de clôture"]) };
  const nb = new Set(gen.flatMap(x => sansAcc(x).match(/\d+(?:[.,]\d+)?\s?(?:m|%|°)\b/g) || []).map(x => x.replace(/\s/g, "")));
  if (nb.size > 1) { ok = false; l.push(`⚠ Plusieurs valeurs dans la règle (${[...nb].join(", ")}) : vérifie laquelle s'applique`); }
  return { ok, l };
}
/* ---------- lecture par paragraphe : titre « Implantation … par rapport aux voies » puis tout son texte ---------- */
const SECTIONS = {
  voie: /par rapport aux voies|par rapport aux emprises publiques|alignement des voies/,
  lim: /limites? separatives?/,
  haut: /hauteur/,
  emp: /emprise au sol/,
  toit: /^(toitures?|couvertures?)\b|aspect des toitures/,
  pente: /^(toitures?|couvertures?)\b|aspect des toitures|pentes? de(s)? toitures?/,
  clo: /cloture/,
  men: /menuiserie|ouvertures|percements|aspect des facades|facades/,
  pluv: /eaux pluviales|gestion des eaux|eaux de pluie/,
  puis: /eaux pluviales|gestion des eaux|eaux de pluie/
};
const SUJET = {
  voie: /voies?|emprises? publiques?|alignement/,
  lim: /limites? separatives?|en limite|sur limite/,
  haut: /hauteur|r\+\d|egout|faitage|acrotere/,
  emp: /emprise au sol|coefficient/,
  toit: /toiture|couverture|ardoise|tuile|pans?\b/,
  pente: /pente|°|degres?/,
  clo: /cloture|haie|grillage|mur/,
  men: /menuiserie|fenetre|volet|ouverture|baie|teinte/,
  pluv: /pluvial|eaux de pluie|infiltr|ruissel/,
  puis: /pluvial|eaux de pluie|infiltr|ruissel/
};
const COMMUN = { pluv: 1, puis: 1 };
const MOT_STRICT = { voie: /voies?|emprises? publiques?/, lim: /limites? separatives?/, haut: /hauteur/, emp: /emprise au sol/, toit: /toiture|couverture/, pente: /pente/, clo: /cloture/, men: /menuiserie/, pluv: /eaux pluviales|eaux de pluie/, puis: /eaux pluviales|eaux de pluie/ };
const MOT_LIB = { voie: "voies", lim: "limites séparatives", haut: "hauteur", emp: "emprise au sol", toit: "toiture", pente: "pente", clo: "clôture", men: "menuiserie", pluv: "eaux pluviales", puis: "eaux pluviales" };
const DEBUT_TITRE = /^(\d?[a-z]{1,4}[a-z]*\s?\.?\s?\d+(\.\d+)*\s*[-–.:]?\s*|\d+\s*[.)-]\s*)?(lucarnes|implantation|hauteur|emprise|toitures?|couvertures?|aspect|clotures?|menuiseries?|ouvertures|percements|facades|gestion|eaux|traitement|volumetrie|stationnement|espaces|desserte|reseaux|caracteristiques|article)/;
const BRUIT = /^(plui\b|reglement (ecrit|de zone)|schema|illustration|page \d+|\d+\s*$)/;
// titres en capitales coupés par le PDF : « C ARACTERISTIQUES », « V OLUMETRIE »
function recolle(a) { return a.replace(/\b([a-z]) (?=[a-z]{4,})/g, "$1"); }
// un vrai titre commence par une majuscule ou un numéro, et n'est pas une fin de phrase (« gestion des eaux pluviales …), sous réserve … »)
function estTitre(a, brut) {
  if (brut !== undefined && !/^[\dA-ZÀ-Ý]/.test(brut.trim())) return false;
  if (/(\.\.\.|…|\))/.test(a) && /[.;,]\s*$/.test(a)) return false;
  if (/\.\s*$/.test(a) && a.split(" ").length > 8) return false;
  return a.length >= 6 && a.length <= 150 && DEBUT_TITRE.test(a) && !/[;,]$/.test(a);
}
function sectionBloc(th, lignes, lib) {
  const L = sansAcc(lib).replace(/\s/g, "");
  let best = null;
  lignes.forEach((x, i) => {
    const a = sansAcc(x.l);
    const sans = a.replace(/^(\d?[a-z]{1,4}[a-z]*\s?\.?\s?\d+(\.\d+)*\s*[-–.:]?\s*|\d+\s*[.)-]\s*)/, "");
    if (!estTitre(a, x.l) || !SECTIONS[th].test(sans)) return;
    const sect = a.match(/(?<!hors\s)secteurs?\s+([0-9a-z ]{2,12}?)(?=\)|$|\s(?:et|ou)\b)/);
    if (sect && sect[1].replace(/\s/g, "") !== L) return;   // paragraphe d'un autre secteur
    let v = 1 + (a.includes(L) ? 3 : 0) + (/hors secteur/.test(a) ? 2 : 0) + (/^implantation|^hauteur|^emprise/.test(a) ? 1 : 0);
    if (!best || v > best.v) best = { i, v };
  });
  if (!best) return null;
  const h = lignes[best.i], corps = []; let horsMaison = false;
  for (let k = best.i + 1; k < lignes.length && corps.length < 60; k++) {
    const a = recolle(sansAcc(lignes[k].l));
    if (/^\d?[a-z]{1,4}\s?\.\s?\d/.test(a) || /^(chapitre|titre)\b/.test(a)) break;
    if (/^(\d?[a-z]{1,4}[a-z]*\s?\.?\s?\d+\s*[-–.]\s*)?caracteristiques\b|\b\d\s*-\s*(volumetrie|qualite|traitement|stationnement|equipements)/.test(a)) break;
    if (a.length > 20 && a.startsWith(sansAcc(h.l).slice(0, 60))) continue;   // même titre répété sous un schéma : le paragraphe continue
    const a2 = a.replace(/^(\d?[a-z]{1,4}[a-z]*\s?\.?\s?\d+(\.\d+)*\s*[-–.:]?\s*|\d+\s*[.)-]\s*)/, "");
    // titre numéroté « 6. Lucarnes et châssis de toiture » : fin du paragraphe (mais pas « 1. Pour les constructions… »)
    if (/^\d{1,2}\s*[.)]\s*[A-ZÀ-Ý][^.;:]{2,70}$/.test(lignes[k].l.trim()) && !/^\d+\s*[.)]\s*pour les/.test(a)) break;
    if (estTitre(a, lignes[k].l) && (Object.values(SECTIONS).some(r => r.test(a2)) || /^(article|volumetrie|stationnement|espaces|desserte|reseaux|caracteristiques|lucarnes|facades|menuiseries|clotures|ouvertures|panneaux|verandas|piscines|abris|adaptation|generalites)/.test(a2))) break;
    if (estTitre(a, lignes[k].l) && Object.values(SECTIONS).concat([/^\d?[a-z]{1,4}[a-z]*\s?\.?\s?\d/, /^(\d+\s*[.)-]\s*)?(article|volumetrie|stationnement|espaces|desserte|reseaux|caracteristiques|lucarnes|facades|menuiseries|clotures|ouvertures)/]).some(r => r.test(a))) break;
    if (BRUIT.test(a)) continue;
    const sousTitre = /^\d+\s*[.)]\s*pour les/.test(a);
    if (sousTitre) horsMaison = !/autres constructions|habitation|logement|maison/.test(a);
    corps.push({ ...lignes[k], hors: horsMaison || sousTitre });
  }
  if (!corps.length) return null;
  const texte = corps.filter(x => !x.hors).map(x => x.l).join(" ").replace(/\s+/g, " ");   // la synthèse ignore « 1. Pour les constructions à destination d'équipements… »
  const phrases = texte.split(/\s\d?[A-Z]{1,3}\s?[A-Z]?\s?\.\s?\d+\s+|(?<=[.;:])\s+(?=[A-ZÀ-Ýa-zà-ÿ•▪●-])|\s*[•▪●]\s*|\s+[-–]\s+(?=[a-zà-ÿA-Z])/).map(s => s.trim()).filter(s => s.length > 8);
  const morceaux = [];   // texte du PLU découpé par page
  corps.forEach(x => { const m = morceaux[morceaux.length - 1]; if (m && m.p === x.p) m.t += " " + x.l; else morceaux.push({ p: x.p, t: x.l }); });
  let total = 0; morceaux.forEach(m => { m.t = m.t.replace(/\s+/g, " ").replace(/\s*([•▪●])\s*/g, "\n$1 ").replace(/(^|[;:.]\s*|\s)-\s+(?=(d[’']|de |du |des |les? |la |pour |en |sur )\S)/g, "$1\n- ").replace(/^\s*\n/, ""); });
  const garde = morceaux.filter(m => (total += m.t.length) < 9000 || m === morceaux[0]);   // tout le paragraphe, même sur plusieurs pages
  return { titre: h.l.replace(/\s+/g, " "), p: h.p, phrases, morceaux: garde };
}
const CONDITION = /secteurs? concern|le long d|dans le cas|en cas d|pour les |sauf |lorsqu|toutefois|a l.exception|annexe|piscine|abris? de jardin|veranda|extension|cas particulier|par exception|derogation/;
function nombre(m) {
  const n = sansAcc(m).match(NUMU); if (!n) return "";
  const u = n[3].replace(/^metres?$/, "m").replace(/^degres?$/, "°").replace(/^m2$/, "m²");
  return (n[1] ? n[1] + " à " : "") + n[2].replace(/\s/g, "") + (/^[°%]$/.test(u) ? "" : " ") + u;
}
/* puisard : la réponse est déduite des mots du PLU (infiltration à la parcelle ou raccordement au réseau) */
function synthesePuisard(phrases) {
  const ph = phrases.filter(s => /pluvia|infiltr|puisard|puits|raccord|reseau|parcelle|ruissel/.test(sansAcc(s)));
  const a = sansAcc(ph.join(" "));
  const inf = /infiltr|puisard|puits d.infiltration|tranchee|noue|(gerees?|traitees?|conservees?) (sur|a) la parcelle|sur le terrain/.test(a);
  const res = /raccord|rejet[^.]{0,40}reseau|reseau (public|collectif|pluvial|d.eaux pluviales)/.test(a);
  const priorite = /(prioritairement|en priorite|doivent etre|obligatoirement)[^.]{0,80}(infiltr|parcelle|terrain)/.test(a) || /(en cas d.impossibilite|a defaut|si[^.]{0,60}(impossible|pas possible)|sauf impossibilite)[^.]{0,120}(raccord|reseau|rejet)/.test(a) || /(raccord|reseau|rejet)[^.]{0,160}(en cas d.impossibilite|a defaut|si[^.]{0,60}(impossible|pas possible)|sauf impossibilite)/.test(a);
  let v;
  if (inf && res && priorite) v = "Oui en principe : infiltration à la parcelle (puisard ou équivalent) ; réseau seulement si l'infiltration est impossible";
  else if (inf && !res) v = "Oui : infiltration à la parcelle (puisard ou équivalent)";
  else if (res && !inf) v = "Non : raccordement au réseau d'eaux pluviales";
  else if (inf && res) v = "Infiltration et réseau cités : lis le texte pour savoir lequel s'applique";
  else v = "Pas indiqué clairement dans ce paragraphe : lis le texte";
  return { v, lignes: [], puis: { inf, res, priorite }, cles: ph.filter(s => /infiltr|puisard|puits|raccord|reseau|parcelle/.test(sansAcc(s))).slice(0, 4) };
}
/* clôtures : « Sur rue : mur plein 1,80 m · mur-bahut 1,60 m … — En limite séparative : … » */
function clotures(phrases) {
  const ctx = { rue: [], lim: [] }; let c = "", type = "";
  phrases.forEach(s => {
    const a = sansAcc(s);
    if (/clotures? (sur|en bordure d[eu']|le long d[eu']) ?(voie|rue|emprise)|sur voie ou emprise publique est edifiee/.test(a) && !/limite separative est edifiee/.test(a)) c = "rue";
    if (/clotures? en limites? separatives?|en limite separative est edifiee/.test(a)) c = "lim";
    if (/toutes ces clotures|cependant autorisee|piliers|portails|recommande/.test(a)) c = "";
    const t = /mur plein/.test(a) ? "mur plein" : /mur.bahut|muret/.test(a) ? "mur-bahut" : /grillage/.test(a) ? "grillage" : /panneaux? occultants?|claustra/.test(a) ? "panneaux occultants" : /\bhaie/.test(a) ? "" : null;
    if (t !== null) type = t;
    if (!c || !type) return;
    const m = a.match(/(?:hauteur (?:maximale|totale)[^.;]*?|ne pouvant exceder|n.excedant pas|maximum de)\s*(?:de |d.)?\s*(\d+(?:[.,]\d+)?)\s*m\b/);
    if (!m || /soubassement/.test(a.slice(0, a.indexOf(m[0])).split(/[;.]/).pop())) return;
    const val = m[1].replace(".", ",") + " m";
    if (!ctx[c].some(x => x[0] === type)) ctx[c].push([type, val]);
  });
  const fmt = l => { const vals = [...new Set(l.map(x => x[1]))]; return vals.length === 1 ? `${vals[0]} maximum (${l.map(x => x[0]).join(", ")})` : l.map(x => `${x[0]} ${x[1]}`).join(" · ") + " maximum"; };
  const out = [];
  if (ctx.rue.length) out.push("Sur rue : " + fmt(ctx.rue));
  if (ctx.lim.length) out.push("En limite séparative : " + fmt(ctx.lim));
  return out.length ? out.join(" — ") : "";
}
function syntheseBloc(th, phrases, lib) {
  if (th === "puis") return synthesePuisard(phrases);
  if (th === "pluv") { const s = synthesePuisard(phrases); const P = s.puis;
    const v = P.inf && P.res && P.priorite ? "Infiltration sur le terrain en priorité ; rejet au réseau d'eaux pluviales seulement si l'infiltration n'est pas possible"
      : P.inf && !P.res ? "Infiltration sur le terrain" : P.res && !P.inf ? "Rejet au réseau d'eaux pluviales" : "";
    if (v) return { v, lignes: [], cles: s.cles, puis: P }; }
  const brut = phrases.map(s => s.replace(/\s*\(cf\.?[^)]*(\)|$)/gi, ""));
  phrases = brut;
  if (th === "pente") phrases = phrases.filter(s => /pente|°|degre|pans?\b|terrasse/.test(sansAcc(s)));
  if (th === "toit") phrases = phrases.filter(s => /materiau|ardoise|tuile|zinc|bac acier|couverture|teinte|pans?\b|forme|vegetalis|terrasse/.test(sansAcc(s)));
  const L = sansAcc(lib || "").replace(/\s/g, "").replace(/[.*+?^${}()|[\]\\]/g, "");
  const autreSecteur = s => { if (!L) return false; const a = sansAcc(s); const m = a.match(new RegExp(L + "\\s?([a-z]{1,4})\\b")); return !!(m && m[1] && !/hors\s+(le\s+)?secteur/.test(a)); };
  const verbe = /\b(est|sont|doi(t|vent)|peu(t|vent)|pourr(a|ont)|ser(a|ont)|devr(a|ont)|ne |limitee?s? a|autorisee?s?|interdite?s?|imposee?s?|fixee?s?|comprise?s? entre|implantee?s?)\b/;
  phrases = phrases.map(s => s.replace(/\s*\b\d?[A-Z]{1,3}\s?[A-Z]?\s?\.\s?\d+\s*\.?\s*$/, "").replace(/\s*\.\s*\d+\s*\.?\s*$/, ".").trim())
    .filter(s => { const a = sansAcc(s); return !autreSecteur(s) && (verbe.test(a) || /^soit\b/.test(a) || /\b(avec|de|a|un|une)\s[^.]*\d/.test(a)); });
  // « dans le reste de la zone » / « dans l'ensemble de la zone » d'abord
  phrases.sort((x, y) => (/(reste|ensemble) de la zone/.test(sansAcc(y)) ? 1 : 0) - (/(reste|ensemble) de la zone/.test(sansAcc(x)) ? 1 : 0));
  const regle = /doi(t|vent)|devront|seront|sera |minim|maxim|au moins|au plus|ne (peut|doit|pourra)|interdit|autoris|impose|obligatoire|soit |limitee?s? a|ne depass|n.excede|comprise? entre|est fixee/;
  const utiles = phrases.filter(s => { const a = sansAcc(s); return NUMU.test(a) || regle.test(a); });
  const gen = utiles.filter(s => !CONDITION.test(sansAcc(s))), cond = utiles.filter(s => CONDITION.test(sansAcc(s)));
  const G = sansAcc(gen.join(" "));
  const nGen = gen.map(nombre).find(Boolean) || "";
  const qual = s => { const a = sansAcc(s); return /minim|au moins|superieur/.test(a) ? " minimum" : /maxim|au plus|depass|excede|inferieur|limitee?s? a/.test(a) ? " maximum" : ""; };
  let v = "", avert = "";
  // distance de recul « sûre » : le chiffre suit « recul / retrait / distance / marge », pas « façade / pignon / longueur… de 4 m »
  const recul = (() => { for (const s of utiles) { const a = sansAcc(s); const re = new RegExp(NUMU.source, "gi"); let m;
      while ((m = re.exec(a))) { const avant = a.slice(Math.max(0, m.index - 60), m.index); const proche = avant.slice(-30);
        if (/recul|retrait|distance|marge|eloign/.test(avant) && !/facade|pignon|longueur|retour|largeur|hauteur|lineaire|superficie|surface/.test(proche) && !/axe des routes|routes? departementales?|route nationale/.test(a)) return nombre(m[0]); } } return ""; })();
  const soits = brut.map(s => s.trim().replace(/^[-–•▪●]\s*/, "")).filter(s => /^soit\b/i.test(s)).map(s => s.replace(/\s*\(.*$/, "").replace(/\s+(dans le cas|lorsque|sauf)\b.*$/i, "").replace(/[\s,;:.]+$/, ""));
  if (th === "voie" && soits.length >= 2 && !/^soit (sur|en) limite/i.test(soits[0])) { v = soits.map(s => s.length > 90 ? s.slice(0, 87) + "…" : s).join(" · "); avert = "Règle à plusieurs cas (alignement partiel, distances…) : lis le texte en dessous"; }
  else if (th === "voie" && /alignement/.test(G) && /soit[^.]{0,80}alignement[^.]{0,120}soit en retrait|alignement ou en retrait/.test(G)) v = recul ? `À l'alignement ou en retrait de ${recul} minimum` : "À l'alignement ou en retrait (pas de distance imposée)";
  else if (th === "lim" && /(doi(t|vent)|devront) etre implantee?s? sur (au moins )?une limite/.test(G)) v = "Sur au moins une limite séparative (obligatoire)" + (recul ? ` · ailleurs, retrait de ${recul} minimum` : "");
  else if (th === "lim" && /soit sur limite|soit en limite|en limite ou|sur limite[^.]{0,60}soit en retrait/.test(sansAcc(brut.join(" ")))) v = recul ? `En limite ou à ${recul} minimum` : "En limite ou en retrait";
  else if ((th === "voie" || th === "lim") && recul) v = `Retrait de ${recul} minimum`;
  else if (th === "voie" || th === "lim") { const g = (gen[0] || "").replace(/[\s,;:]+$/, ""); v = g.length > 200 ? g.slice(0, 197) + "…" : g; avert = "Pas de distance claire : lis le texte en dessous"; }
  else if (th === "clo" && clotures(brut)) { v = clotures(brut); const ex = brut.find(s => /cependant autorisee|toutefois/.test(sansAcc(s)) && NUMU.test(sansAcc(s))); if (ex) v += ` · cas particulier : ${nombre(ex)} (voir le texte)`; }
  else if (th === "toit" && gen.some(x => /materiau|ardoise|tuile/.test(sansAcc(x)))) {
    // la phrase qui nomme les matériaux (ardoise, tuile…) passe avant les généralités sur l'« aspect satisfaisant »
    const g = (gen.find(x => /ardoise|tuile|zinc|bac acier/.test(sansAcc(x))) || gen.find(x => /materiau/.test(sansAcc(x)))).replace(/[\s,;:]+$/, "");
    v = g.length > 320 ? g.slice(0, 317) + "…" : g;
    const p2 = gen.find(x => /(deux|2) pans/.test(sansAcc(x)));
    if (p2 && !/pans/.test(sansAcc(v))) v += " · au minimum deux pans";
  }
  else if (th === "men" && brut.some(x => /couleur|teinte|pvc|bois|alu|colore/.test(sansAcc(x)))) {
    v = [...brut.filter(x => /couleur|teinte|pvc|\bbois|\balu|colore/.test(sansAcc(x))), ...brut.filter(x => /coffre/.test(sansAcc(x)))].slice(0, 3).map(x => x.replace(/\s*\(cf[^)]*\)?.*$/i, "").replace(/[\s,;:]+$/, "")).join(" · ");
    if (v.length > 440) v = v.slice(0, 437) + "…";
  }
  else if (gen.some(x => /\br\s*\+\s*\d/i.test(x))) { const s = gen.find(x => /\br\s*\+\s*\d/i.test(x)); v = s.match(/\bR\s*\+\s*\d+(?:\s*\+\s*(?:combles?|attique)(?:\s+am[ée]nag[ée]e?s)?)?/i)[0].replace(/\s+/g, "").replace(/^r/, "R") + " maximum"; const m = nGen && gen.find(x => nombre(x)); if (m) v += " · " + nombre(m) + qual(m); }
  else if (nGen) { const s = gen.find(x => nombre(x)); v = nGen + (nombre(s).includes(" à ") ? "" : qual(s)); }
  else if (gen[0]) { const g = gen[0].replace(/[\s,;:]+$/, ""); v = g.length > 160 ? g.slice(0, 157) + "…" : g; }
  else if (cond.length) { const s = cond.find(x => nombre(x)) || cond[0]; v = (nombre(s) || s.slice(0, 60)) + " (cas particulier)"; }
  const nCond = cond.map(nombre).find(Boolean);
  const nCondR = (() => { for (const s of cond) { const a = sansAcc(s); const re = new RegExp(NUMU.source, "gi"); let m;
      while ((m = re.exec(a))) { const avant = a.slice(Math.max(0, m.index - 60), m.index); if (/recul|retrait|distance|marge/.test(avant) && !/facade|pignon|longueur|retour|largeur|hauteur/.test(avant.slice(-30))) return nombre(m[0]); } } return ""; })();
  if (nCondR && v && th === "voie" && !avert && !v.includes(nCondR)) v += ` · cas particulier : ${nCondR}`;
  const court = s => { s = s.replace(/^[\s,;:–-]+|[\s,;:]+$/g, ""); s = s.charAt(0).toUpperCase() + s.slice(1); return s.length > 220 ? s.slice(0, 217) + "…" : s; };
  const lignes = [...gen.slice(0, 3).map(court), ...cond.slice(0, 3).map(s => "Cas particulier : " + court(s).replace(/^./, c => c.toLowerCase()))];
  // phrases qui portent la règle : surlignées en vert dans le texte du PLU
  const exception = /pourr?a(ient)? etre autorisee?s? si|peut etre autorisee? si|ne s.appliquent pas/;
  let cles = (gen.length ? gen : cond).filter(s => (NUMU.test(sansAcc(s)) || regle.test(sansAcc(s))) && !exception.test(sansAcc(s)));
  if (th === "toit") cles = cles.filter(s => /ardoise|tuile|zinc|bac acier|pans|vegetalis/.test(sansAcc(s)));
  if (th === "men") cles = brut.filter(s => /couleur|teinte|pvc|\bbois|\balu|colore|coffre/.test(sansAcc(s)));
  if (th === "clo") cles = brut.filter(s => /hauteur (maximale|totale)|ne pouvant exceder|lotissement/.test(sansAcc(s)) && !/soutenement|piliers/.test(sansAcc(s)));
  const src = gen.find(x => v && (x.includes(v.replace(/ maximum| minimum/g, "")) || /\br\s*\+\s*\d/i.test(x) && /R\+/.test(v))) || "";
  return { v, lignes, cles: cles.slice(0, 10), src, avert, clo: th === "clo" && /^(Sur rue|En limite)/.test(v) };
}

/* ---------- synthèse d'une case : le chiffre d'abord, puis une phrase courte ---------- */
const sansAcc = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const THEMES = {
  voie: /retrait|recul|alignement|voie|emprise publique/,
  lim: /limite|separative|h\s*\/\s*2|distance|retrait|recul/,
  haut: /hauteur|egout|faitage|acrotere|r\s*\+\s*\d/,
  toit: /toiture|ardoise|tuile|couverture|materiau|zinc|toit/,
  pente: /pente|°|degre|versant|pans?\b/,
  emp: /emprise au sol|coefficient d.emprise|%/,
  clo: /cloture|haie|grillage|portail|mur bahut|muret/,
  men: /menuiserie|volet|bois|pvc|alu|couleur|teinte|fenetre|baie/,
  pluv: /pluvia|infiltr|ruissel|recuper|retention|cuve|exutoire/
};
const CONTRE = { voie: /limite|separative/, lim: /alignement|voie|emprise publique/, haut: /cloture/, clo: /construction|egout|faitage/ };
const NUMU = /(?:entre\s+(\d+(?:[.,]\d+)?)\s*(?:m|%|°|degres?)?\s+et\s+)?(\d+(?:[.,]\s?\d+)?)\s*(metres?|m²|m2|m\b|%|°|degres?|cm)/i;
function themeDe(c) {
  const low = (c.t || "").toLowerCase();
  if (/clôture|cloture/.test(low)) return "clo";
  if (/voirie|voie|alignement/.test(low)) return "voie";
  if (/limite|séparativ/.test(low)) return "lim";
  if (/pente|degr[ée]/.test(low) && /toit/.test(low)) return "pente";
  if (/toit|couverture/.test(low)) return "toit";
  if (/emprise/.test(low)) return "emp";
  if (/menuiser/.test(low)) return "men";
  if (/hauteur/.test(low)) return "haut";
  if (/menuiser/.test(low)) return "men";
  if (/puisard|puits/.test(low)) return "puis";
  if (/pluie|pluvia/.test(low)) return "pluv";
  return "";
}
function synthese(c, sc) {
  const th = themeDe(c), re = THEMES[th] || new RegExp((c.mots || []).map(m => sansAcc(m).replace(/[.*+?^${}()|[\]\\]/g, "")).join("|") || "x");
  const morceaux = [];
  sc.forEach((ph, rang) => ph.t.split(/[;:•]|\s[-–]\s|\(|\)|\.\s|\n|,\s(?=soit|sauf|ou\s|et\s)/).forEach(m => {
    m = m.replace(/\s+/g, " ").replace(/^[\s,.\-–]+|[\s,.]+$/g, "").trim();
    if (m.length < 8 || m.length > 160) return;
    const a = sansAcc(m);
    if (!re.test(a)) return;
    let v = 3;
    if (NUMU.test(a)) v += 3;
    if (/minim|maxim|au moins|au plus|ne (peut|doit)|doi(t|vent)|interdit|obligatoire|autoris|impose|inferieur|superieur|egal|comprise?/.test(a)) v += 2;
    if (th === "lim" && /limite/.test(a)) v += 2;
    if (th === "voie" && /retrait|recul|alignement/.test(a)) v += 2;
    if (CONTRE[th] && CONTRE[th].test(a)) return;
    if (/schema|illustrati|figure|croquis/.test(a)) v -= 4;
    v -= rang;
    if (v > 2) morceaux.push({ m, v });
  }));
  morceaux.sort((a, b) => b.v - a.v);
  const vus = [], garde = [];
  for (const x of morceaux) { const k = x.m.toLowerCase().slice(0, 30); if (vus.includes(k)) continue; vus.push(k); if (garde.length && !NUMU.test(sansAcc(x.m))) continue; garde.push(x.m); if (garde.length === 2) break; }
  const prem = garde.find(m => NUMU.test(sansAcc(m))) || "";
  let v = "";
  if (prem) {
    const n = sansAcc(prem).match(NUMU);
    const u = n[3].replace(/^metres?$/, "m").replace(/^degres?$/, "°").replace(/^m2$/, "m²");
    const sep = /^[°%]$/.test(u) ? "" : " ";
    v = (n[1] ? n[1] + " à " : "") + n[2].replace(/\s/g, "") + sep + u;
    if (!n[1]) { const a = sansAcc(prem); if (/minim|au moins|superieur/.test(a)) v += " minimum"; else if (/maxim|au plus|ne (peut|doit) (pas )?(depasser|exceder)|ne depasser|inferieur/.test(a)) v += " maximum"; }
  } else if (garde[0]) v = garde[0].length > 60 ? garde[0].slice(0, 57) + "…" : garde[0];
  const s = garde.map(m => m.charAt(0).toUpperCase() + m.slice(1)).join(". ");
  return { v, s: s ? s + "." : "" };
}

/* ---------- le PLU de la zone seulement (pages extraites du règlement) ---------- */
let libP = null;
function chargerPdfLib() {
  if (window.PDFLib) return Promise.resolve();
  return libP || (libP = new Promise((ok, ko) => {
    const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
    s.onload = ok; s.onerror = () => { libP = null; ko(new Error("outil PDF injoignable")); }; document.head.appendChild(s);
  }));
}
async function ouvrirZone(d, btn) {
  const t = btn.textContent; btn.disabled = true; btn.textContent = "Préparation des pages " + d.zonePages.de + " à " + d.zonePages.a + "…";
  try {
    await chargerPdfLib();
    const src = await PDFLib.PDFDocument.load(await (await fetch(d.pdf)).arrayBuffer(), { ignoreEncryption: true });
    const out = await PDFLib.PDFDocument.create();
    const idx = []; for (let i = d.zonePages.de - 1; i < Math.min(d.zonePages.a, src.getPageCount()); i++) idx.push(i);
    (await out.copyPages(src, idx)).forEach(p => out.addPage(p));
    const url = URL.createObjectURL(new Blob([await out.save()], { type: "application/pdf" }));
    const a = document.createElement("a"); a.href = url;
    a.download = `PLU zone ${(d.zone?.libelle || "").replace(/[^\w-]/g, "")} - pages ${d.zonePages.de} a ${d.zonePages.a}.pdf`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    btn.textContent = "PDF de la zone enregistré dans tes téléchargements";
    setTimeout(() => { btn.textContent = t; btn.disabled = false; }, 4000); return;
  } catch (e) { alert0(btn, "Impossible de découper le PDF (" + e.message + "). Ouvre le règlement complet en bas, pages " + d.zonePages.de + " à " + d.zonePages.a + "."); }
  btn.textContent = t; btn.disabled = false;
}
function alert0(btn, m) { const p = btn.parentNode.querySelector(".zerr"); if (p) p.textContent = m; }

/* ---------- affichage d'un dossier ---------- */
function renderDos(d) {
  const z = d.zone;
  const [lon, lat] = d.pt || [];
  const carte = lon ? `https://www.geoportail-urbanisme.gouv.fr/map/#tile=1&lon=${(+lon).toFixed(6)}&lat=${(+lat).toFixed(6)}&zoom=17` : "";
  $("sum").innerHTML = `${z ? `<span class="zone">Zone ${esc(z.libelle)}</span>` : ""}<h1>${esc(d.adresse)}</h1>
   <details class="chzone" ${d.zones && d.zones[0] && d.zones[0].libelle && !d.zoneForcee ? "open" : ""}><summary>${d.zones && d.zones[0] && d.zones[0].libelle && !d.zoneForcee ? "⚠ La parcelle touche plusieurs zones : changer la zone" : "Changer la zone"}</summary>
     ${choixZones(d).length ? `<div class="zbtns">${choixZones(d).map((x, i) => `<button type="button" class="zb ${x.libelle === z?.libelle ? "on" : ""}" data-z="${i}">${esc(x.libelle)}${x.pct ? ` <small>${x.pct} %</small>` : ""}</button>`).join("")}</div><small class="zaide">Zones autour du terrain, trouvées sur le Géoportail. Compare avec la carte.</small>` : ""}
     <div class="zman"><input id="zman" placeholder="ou tape la zone, ex. 1AUh" autocomplete="off" autocapitalize="characters"><button type="button" class="ghost" id="zok">OK</button></div></details>
   ${d.methode || carte ? `<p class="meth">${esc(d.methode || "")}${carte ? ` · <a href="${carte}" target="_blank" rel="noopener">Vérifier sur la carte</a>` : ""}</p>` : ""}
   <p>${d.parcelle ? `Parcelle ${esc(d.parcelle.section)} ${esc(d.parcelle.numero)}${d.parcelle.surface ? " · " + esc(d.parcelle.surface) + " m²" : ""} · ` : ""}${d.lot ? "Lot " + esc(d.lot) + " · " : ""}${d.doc ? esc(d.doc.type || "") + (d.doc.date ? " approuvé le " + esc(String(d.doc.date).slice(0, 10).split("-").reverse().join("/")) : "") : ""}</p>`;
  $("sum").insertAdjacentHTML("beforeend", `<div class="row2 meta"><div><label>Client</label><input data-m="client" value="${esc(d.client)}" placeholder="Nom du client"></div><div><label>Lotissement ou terrain</label><input data-m="lotis" value="${esc(d.lotis)}" placeholder="Nom"></div></div>`);
  const mm = memes({ adresse: d.adresse, lotis: d.lotis, client: d.client, sec: d.parcelle?.section || d.sec, num: d.parcelle ? String(d.parcelle.numero) : d.num, insee: d.insee }, d.id);
  if (mm.length) $("sum").insertAdjacentHTML("beforeend", `<div class="deja"><b>Autres dossiers liés :</b>${mm.slice(0, 4).map(x => `<a href="#d=${esc(x.d.id)}">${esc(x.d.client || x.d.lotis || x.d.titre)} <small>(${esc(x.why.join(", "))}, le ${esc(x.d.date)})</small></a>`).join("")}</div>`);
  const pdfz = safeUrl(d.pdf);
  if (pdfz && d.zonePages) $("sum").insertAdjacentHTML("beforeend", `<div class="pluzone"><b>PLU de la zone ${esc(d.zone?.libelle || "")}</b><span class="pp">Pages ${d.zonePages.de} à ${d.zonePages.a}</span><span>sur les ${d.zonePages.total} pages du règlement</span><button class="go" type="button" id="zonebtn">Ouvrir seulement ces pages</button><a class="lien2" href="${esc(pdfz)}#page=${d.zonePages.de}" target="_blank" rel="noopener">ou le règlement complet (aller à la page ${d.zonePages.de})</a><button class="ghost refaire" type="button" id="relire3" ${lecture[d.id] && !/✓|!/.test(lecture[d.id]) ? "disabled" : ""}>${esc(lecture[d.id] || "↻ Refaire la synthèse du PLU")}</button><p class="zerr"></p></div>`);
  else if (pdfz) $("sum").insertAdjacentHTML("beforeend", `<div class="pluzone"><b>PLU de la zone ${esc(d.zone?.libelle || "")}</b><span>Pages de la zone pas encore repérées.</span><button class="go" type="button" id="relire2">Trouver les pages de ma zone</button><a class="lien2" href="${esc(pdfz)}" target="_blank" rel="noopener">ou le règlement complet</a><button class="ghost refaire" type="button" id="relire3" ${lecture[d.id] && !/✓|!/.test(lecture[d.id]) ? "disabled" : ""}>${esc(lecture[d.id] || "↻ Refaire la synthèse du PLU")}</button></div>`);
  else $("sum").insertAdjacentHTML("beforeend", `<div class="pluzone"><b>PLU de la zone ${esc(d.zone?.libelle || "")}</b><span>Règlement pas encore trouvé ou pas encore lu.</span><button class="ghost refaire" type="button" id="relire3" ${lecture[d.id] && !/✓|!/.test(lecture[d.id]) ? "disabled" : ""}>${esc(lecture[d.id] || "↻ Refaire la synthèse du PLU")}</button></div>`);
  if (d.caps && d.caps.length) $("sum").insertAdjacentHTML("beforeend", `<div class="caps dos">${d.caps.map((c, i) => `<button type="button" class="capv" data-v="${i}"><img src="${c}" alt="Capture ${i + 1}" referrerpolicy="no-referrer"></button>`).join("")}</div>`);
  if (d.colle) $("sum").insertAdjacentHTML("beforeend", `<details class="colle-txt"><summary>Texte collé (plan de vente / lotissement)</summary><p>${esc(d.colle).replace(/\n/g, "<br>")}</p></details>`);
  // anciennes lignes « en cours » restées d'une lecture interrompue : on les enlève
  if (!lecture[d.id] && !enCours[d.id] && (d.steps || []).some(s => /^Lecture du r/.test(s.txt))) { d.steps = d.steps.filter(s => !/^Lecture du r/.test(s.txt)); saveD(d); }
  // vérification de la zone faite tout de suite, sans relire le règlement
  if (!d.verif && d.zone && d.zonePages && !verifEnCours[d.id]) { verifEnCours[d.id] = 1; verifierZone(d).then(() => { delete verifEnCours[d.id]; if (location.hash === "#d=" + d.id) renderDos(d); }); }
  if (d.pt && (!d.cases?.abf?.v || !d.cases?.risq?.v) && !autosEnCours[d.id] && !enCours[d.id] && !autosFait[d.id]) { autosEnCours[d.id] = autosFait[d.id] = 1; autos(d).then(() => { delete autosEnCours[d.id]; if (location.hash === "#d=" + d.id) renderDos(d); }); }
  let vz = false;
  $("steps").innerHTML = (d.steps || []).map(s => {
    const t = s.txt.toLowerCase(), zz = (d.zone?.libelle || "").toLowerCase();
    const zl = !vz && d.verif && zz && (t === "zone choisie par toi : " + zz || t.startsWith("zone " + zz + " :") || t === "zone " + zz);
    if (zl) vz = true;
    return `<li class="${esc(s.cls)}">${esc(s.txt)}${zl ? ` <span class="verif ${esc(d.verif.ok)}">${esc(d.verif.txt)}</span>` : ""}</li>`;
  }).join("");
  $("cases").innerHTML = lesCases().filter(c => c.t).map(c => {
    const x = d.cases[c.k] || {};
    const full = x.v || (x.cites && x.cites.length);
    return `<li class="case ${full ? "full" : ""}"><div class="ch"><h3>${esc(c.t)}</h3>${full ? (x.valide ? `<span class="st f">Vérifié par toi ✓</span>` : x.ctrl && x.ctrl.ok ? `<span class="st f">Contrôlé ✓</span>` : `<span class="st v">À relire</span>`) : ""}</div>
     <div class="body"><textarea class="val" data-k="${c.k}" rows="1" placeholder="À remplir" aria-label="${esc(c.t)}">${esc(x.v)}</textarea>
     ${x.ctrl ? `<ul class="ctrl">${x.ctrl.l.map(t => `<li class="${/^✓/.test(t) ? "ok" : /^✗/.test(t) ? "ko" : "av"}">${esc(t)}</li>`).join("")}</ul>` : ""}
     ${x.note ? `<p class="note">${esc(x.note)}</p>` : ""}
     ${x.cites && x.cites.length ? `<details open><summary>Texte du PLU (page${x.cites.length > 1 ? "s" : ""} ${[...new Set(x.cites.map(q => (q.ref.match(/(\d+)\s*$/) || [])[1]).filter(Boolean))].join(", ")})</summary><div class="plu">${x.cites.map(q => `<span class="ref">${esc(q.ref)}</span><p class="cit">${grasNombres(surligner(esc(q.q), x.cles)).replace(/\n/g, "<br>")}</p>`).join("")}</div></details>` : ""}
     ${full ? `<button type="button" class="valide ${x.valide ? "on" : ""}" data-valide="${c.k}">${x.valide ? "✓ Vérifié par toi (appuie pour annuler)" : "J'ai relu le texte du PLU : c'est bon"}</button>` : ""}
     <textarea class="mine" data-n="${c.k}" rows="1" placeholder="Ma note">${esc(x.mine)}</textarea></div></li>`;
  }).join("");
  document.querySelectorAll("#cases textarea.val").forEach(t => { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; });
  const pdf = safeUrl(d.pdf);
  $("pdf").hidden = !pdf; if (pdf) $("pdf").href = pdf;
  $("pdfpick").hidden = false;
}
/* ---------- voir une capture en grand, dans l'appli ---------- */
function voirImage(src) {
  const o = document.createElement("div"); o.className = "visu";
  o.innerHTML = `<div class="visu-bar"><span>Touche l'image pour zoomer</span><button type="button" aria-label="Fermer">✕</button></div><div class="visu-in"><img alt="Capture" referrerpolicy="no-referrer"></div>`;
  o.querySelector("img").src = src;
  o.querySelector("button").onclick = () => { o.remove(); history.back(); };
  o.querySelector("img").onclick = e => e.target.classList.toggle("zoom");
  document.body.appendChild(o); history.pushState({ visu: 1 }, "", location.href);
  const fermer = () => { o.remove(); window.removeEventListener("popstate", fermer); };
  window.addEventListener("popstate", fermer);
}
document.addEventListener("click", e => {
  const b = e.target.closest(".capv, #caps figure img"); if (!b) return;
  const img = b.tagName === "IMG" ? b : b.querySelector("img"); if (img) { e.preventDefault(); voirImage(img.src); }
});

/* ---------- compléter un dossier existant ---------- */
const dosCourant = () => { const m = location.hash.match(/^#d=([\w-]+)/); return m && getD(m[1]); };
function remplirComplete(d) {
  $("dcolle").value = ""; $("dtrouve").hidden = true;
  $("dadr").value = d.adresse || ""; $("dsec").value = d.parcelle?.section || d.sec || ""; $("dnum").value = d.parcelle ? String(d.parcelle.numero).replace(/^0+/, "") : d.num || "";
}
function analyserDos() {
  const r = analyser($("dcolle").value), bits = [];
  if (r.adr) { $("dadr").value = r.adr; bits.push("adresse"); }
  if (r.sec) { $("dsec").value = r.sec; $("dnum").value = r.num; bits.push("parcelle " + r.sec + " " + r.num); }
  if (r.lot) bits.push("lot " + r.lot);
  $("dtrouve").hidden = false;
  $("dtrouve").textContent = bits.length ? "Trouvé : " + bits.join(" · ") + ". Vérifie puis appuie sur Relancer la recherche." : "Rien de nouveau reconnu. Tu peux corriger l'adresse ou la parcelle à la main.";
}
async function captureDos(blob) {
  const d = dosCourant(); if (!d) return;
  let url; try { url = await reduire(blob); } catch (e) { return; }
  d.caps = d.caps || []; d.caps.push(url); saveD(d); renderDos(d);
  $("dtrouve").hidden = false; $("dtrouve").textContent = "Je lis la capture d'écran… (quelques secondes)";
  try {
    await chargerTess();
    const t = ((await Tesseract.recognize(url, "fra")).data.text || "").trim();
    if (t) $("dcolle").value = ($("dcolle").value.trim() ? $("dcolle").value.trim() + "\n\n" : "") + t;
    analyserDos();
  } catch (e) { $("dtrouve").textContent = "Image ajoutée au dossier. Je n'ai pas pu lire son texte."; }
}
$("dcapfile").addEventListener("change", async e => { for (const f of [...e.target.files]) await captureDos(f); e.target.value = ""; });
$("dcolle").addEventListener("paste", e => {
  const imgs = [...(e.clipboardData && e.clipboardData.items || [])].filter(x => x.type.startsWith("image/"));
  if (imgs.length) { e.preventDefault(); imgs.forEach(x => captureDos(x.getAsFile())); }
});
$("dcolle").addEventListener("input", () => {
  const liens = $("dcolle").value.match(/https?:\/\/\S+\.(?:jpe?g|png|webp|gif|avif)(?:\?\S*)?/gi) || [];
  if (liens.length) {
    const d = dosCourant(); let t = $("dcolle").value;
    if (d) { d.caps = d.caps || []; liens.forEach(l => { t = t.replace(l, ""); if (!d.caps.includes(l)) d.caps.push(l); }); saveD(d); renderDos(d); }
    $("dcolle").value = t.trim();
  }
  analyserDos();
});
$("dpaste").addEventListener("click", async () => {
  if (await collerAppli(captureDos, t => { $("dcolle").value = ($("dcolle").value.trim() ? $("dcolle").value.trim() + "\n\n" : "") + t; $("dcolle").dispatchEvent(new Event("input")); })) return;
  try {
    if (navigator.clipboard.read) {
      let image = false;
      for (const it of await navigator.clipboard.read()) { const ty = it.types.find(x => x.startsWith("image/")); if (ty) { image = true; await captureDos(await it.getType(ty)); } }
      if (image) return;
    }
  } catch (e) {}
  try { const t = await navigator.clipboard.readText(); if (t) { $("dcolle").value = ($("dcolle").value.trim() ? $("dcolle").value.trim() + "\n\n" : "") + t; $("dcolle").dispatchEvent(new Event("input")); return; } } catch (e) {}
  $("dcolle").focus();
});
$("relancer").addEventListener("click", async () => {
  const d = dosCourant(); if (!d) return;
  const b = $("relancer"); b.disabled = true; b.textContent = "Recherche…";
  try {
    const q = $("dadr").value.trim();
    if (q && q !== d.adresse) {
      const f = (await geocode(q, 1))[0];
      if (!f) throw new Error("Adresse introuvable");
      d.adresse = f.properties.label; d.insee = f.properties.citycode; d.pt = f.geometry.coordinates; delete d.zoneForcee;
    }
    d.sec = $("dsec").value.trim().toUpperCase(); d.num = $("dnum").value.trim();
    const t = $("dcolle").value.trim(); if (t) d.colle = (d.colle ? d.colle + "\n\n" : "") + t;
    const lot = analyser(t).lot; if (lot) d.lot = lot;
    ["parcelle", "zone", "zones", "zonesProches", "zonePages", "verif", "doc", "pdf", "abf", "risques"].forEach(k => delete d[k]);
    Object.keys(d.cases || {}).forEach(k => { const c = d.cases[k]; if (!c.edit && !c.mine) delete d.cases[k]; else { delete c.cites; delete c.syn; } });
    d.titre = (d.client || d.lotis ? [d.client, d.lotis].filter(Boolean).join(" · ") + " — " : "") + d.adresse;
    saveD(d); $("complete").open = false; window.scrollTo(0, 0);
    await remplir(d); remplirComplete(d);
  } catch (e) { $("dtrouve").hidden = false; $("dtrouve").textContent = (e.message || "Recherche impossible") + ". Vérifie l'adresse."; }
  b.disabled = false; b.textContent = "Relancer la recherche avec ces infos";
});
$("sum").addEventListener("input", e => {
  const k = e.target.dataset.m; if (!k) return;
  const m = location.hash.match(/^#d=([\w-]+)/); const d = m && getD(m[1]); if (!d) return;
  d[k] = e.target.value.trim();
  d.titre = (d.client || d.lotis ? [d.client, d.lotis].filter(Boolean).join(" · ") + " — " : "") + d.adresse + (d.parcelle ? " · " + d.parcelle.section + " " + d.parcelle.numero : "");
  saveD(d);
});
$("sum").addEventListener("click", e => {
  if (e.target.id === "zok") {
    const d = dosCourant(); const v = $("zman").value.trim(); if (!d || !v) return;
    const x = choixZones(d).find(q => q.libelle.toLowerCase() === v.toLowerCase()) || { ...(d.zone || {}), libelle: v, libelong: "" };
    changerZone(d, x); return;
  }
  const zb = e.target.closest("[data-z]");
  if (zb) {
    const m = location.hash.match(/^#d=([\w-]+)/); const d = m && getD(m[1]); if (!d) return;
    const x = choixZones(d)[+zb.dataset.z]; if (!x || x.libelle === d.zone?.libelle) return;
    changerZone(d, x); return;
  }
  if (e.target.id === "relire3") { $("relire").click(); return; }
  if (e.target.id === "relire2") { $("relire").click(); e.target.disabled = true; e.target.textContent = "Lecture du règlement…"; return; }
  if (e.target.id !== "zonebtn") return;
  const m = location.hash.match(/^#d=([\w-]+)/); const d = m && getD(m[1]); if (d) ouvrirZone(d, e.target);
});
$("relire").addEventListener("click", async () => {
  const m = location.hash.match(/^#d=([\w-]+)/); const d = m && getD(m[1]); if (!d) return;
  await lireReglement(d);
});
$("cases").addEventListener("click", e => {
  const b = e.target.closest("[data-valide]"); if (!b) return;
  const d = dosCourant(); if (!d) return;
  const x = d.cases[b.dataset.valide] = d.cases[b.dataset.valide] || {};
  x.valide = !x.valide; saveD(d); renderDos(d);
});
$("cases").addEventListener("input", e => {
  if (e.target.matches("textarea.val")) { e.target.style.height = "auto"; e.target.style.height = e.target.scrollHeight + "px"; }
  const m = location.hash.match(/^#d=([\w-]+)/); if (!m) return;
  const d = getD(m[1]); if (!d) return;
  const k = e.target.dataset.k || e.target.dataset.n; if (!k) return;
  d.cases[k] = d.cases[k] || {};
  if (e.target.dataset.k) { d.cases[k].v = e.target.value; d.cases[k].edit = true; } else d.cases[k].mine = e.target.value;
  saveD(d);
});
$("pdffile").addEventListener("change", async e => {
  const f = e.target.files[0]; const m = location.hash.match(/^#d=([\w-]+)/);
  if (!f || !m) return; const d = getD(m[1]);
  await lireReglement(d, new Uint8Array(await f.arrayBuffer()));
  e.target.value = "";
});
$("del").addEventListener("click", () => {
  const m = location.hash.match(/^#d=([\w-]+)/); if (!m) return;
  const b = $("del");
  if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Appuie encore pour confirmer"; setTimeout(() => { delete b.dataset.sure; b.textContent = "Supprimer ce dossier"; }, 4000); return; }
  store(load().filter(d => d.id !== m[1])); delete b.dataset.sure; b.textContent = "Supprimer ce dossier"; location.hash = "";
});

/* ---------- sauvegarde / restauration ---------- */
$("exp").addEventListener("click", () => {
  // Le fichier garde les dossiers ET les noms des cases (utile pour passer à l'appli du téléphone).
  const donnees = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^plu-/.test(k)) donnees[k] = localStorage.getItem(k); }
  const blob = new Blob([JSON.stringify({ app: "dossiers-plu", date: new Date().toISOString(), dossiers: load(), donnees }, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = "dossiers-plu-" + new Date().toISOString().slice(0, 10) + ".json"; document.body.appendChild(a); a.click(); a.remove();
});
$("imp").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const o = JSON.parse(await f.text());
    // ancien fichier : la liste des dossiers ; nouveau fichier : { dossiers, donnees } avec aussi les noms des cases
    let inc = Array.isArray(o) ? o : (o && Array.isArray(o.dossiers)) ? o.dossiers : null;
    if (!inc && o && o.donnees && o.donnees[LS]) inc = JSON.parse(o.donnees[LS]);
    if (!Array.isArray(inc)) throw 0;
    if (o && o.donnees && o.donnees["plu-cases-v1"] && !localStorage.getItem("plu-cases-v1")) { localStorage.setItem("plu-cases-v1", o.donnees["plu-cases-v1"]); }
    const a = load(); inc.forEach(d => { if (d && d.id && !a.some(x => x.id === d.id)) a.push(d); }); store(a); renderList();
    alertErr("");
  } catch (err) { alertErr("Ce fichier n'est pas une sauvegarde de dossiers PLU."); }
  e.target.value = "";
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
route();
}
