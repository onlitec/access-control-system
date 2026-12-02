const $ = (id) => document.getElementById(id);
const token = decodeURIComponent(location.pathname.split('/')[2] || '');
const API = '/api/public/invite/' + encodeURIComponent(token);
const FACE_MAX = 95 * 1024;   // o HikCentral aceita JPG de 10 a 100 KB para o rosto
const DOC_MAX = 900 * 1024;

function msg(text, error) { $('msg').textContent = text || ''; $('msg').className = error ? 'err' : ''; }
const fmtDay = (d) => d.split('-').reverse().join('/');

function showStatus(title, text) {
  $('form').hidden = true; $('status').hidden = false;
  $('status-title').textContent = title; $('status-text').textContent = text;
}

// ---------- visitas guardadas neste aparelho (só o link e o último estado; nada de fotos) ----------
const STORE = 'visitas';
function readVisits() { try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch { return []; } }
function writeVisits(list) { try { localStorage.setItem(STORE, JSON.stringify(list.slice(0, 20))); } catch { /* modo privado */ } }
function remember(inv) {
  const entry = { token, residentName: inv.residentName, status: inv.visit ? inv.visit.status : inv.state, visitDate: inv.visit ? inv.visit.visitDate : null, at: Date.now() };
  writeVisits([entry, ...readVisits().filter((v) => v.token !== token)]);
}
function forget(t) { writeVisits(readVisits().filter((v) => v.token !== t)); }

const LABEL = { APPROVED: ['Acesso liberado', 'ok'], REJECTED: ['Recusado', 'err'], CANCELLED: ['Cancelada', 'err'], PENDING_APPROVAL: ['Aguardando aprovação', 'warn'], OPEN: ['Cadastro não enviado', 'warn'], EXPIRED: ['Convite vencido', 'err'] };

function showHome() {
  $('head').hidden = true; $('home').hidden = false;
  const list = readVisits();
  const box = $('visits'); box.textContent = '';
  if (!list.length) { const p = document.createElement('p'); p.textContent = 'Nenhuma visita neste aparelho ainda.'; box.append(p); return; }
  for (const v of list) {
    const a = document.createElement('a'); a.className = 'item'; a.href = '/v/' + encodeURIComponent(v.token);
    const b = document.createElement('b'); b.textContent = `Convite de ${v.residentName}`;
    const meta = document.createElement('span'); meta.className = 'muted'; meta.textContent = v.visitDate ? `Visita em ${fmtDay(v.visitDate)} ` : '';
    const [label, cls] = LABEL[v.status] || ['Ver convite', 'warn'];
    const tag = document.createElement('span'); tag.className = 'tag ' + cls; tag.textContent = label;
    a.append(b, meta, tag); box.append(a);
  }
}

function showVisit(visit) {
  offerNotify(visit.status);
  if (visit.status === 'APPROVED') showStatus('Acesso liberado', `Sua visita de ${fmtDay(visit.visitDate)} foi aprovada. Apresente-se à portaria; seu rosto será reconhecido.`);
  else if (visit.status === 'REJECTED') showStatus('Cadastro recusado', visit.rejectReason ? 'Motivo: ' + visit.rejectReason : 'O morador não aprovou este cadastro.');
  else if (visit.status === 'CANCELLED') showStatus('Visita cancelada', 'O morador cancelou esta visita.');
  else showStatus('Aguardando aprovação', `Recebemos seu cadastro${visit.name ? ', ' + visit.name : ''}. Assim que o morador aprovar, esta página mostra o acesso liberado.`);
}

async function load() {
  const res = await fetch(API, { cache: 'no-store' });
  if (res.status === 404) { forget(token); showStatus('Convite não encontrado', 'Confira o link recebido.'); return null; }
  if (!res.ok) throw new Error('falha ' + res.status);
  const inv = await res.json();
  remember(inv);
  return inv;
}

// ---------- app instalável e avisos ----------
let swReg = null;
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function b64ToBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function pushKey() {
  const res = await fetch('/api/public/push/key', { cache: 'no-store' });
  const data = await res.json();
  return data.enabled ? data.publicKey : null;
}

async function subscribe(key, existing) {
  const sub = existing || await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const res = await fetch(API + '/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Não foi possível ativar os avisos.'); }
}

/** Oferece aviso no celular enquanto a visita está em aberto. No iPhone, só funciona com o app instalado. */
async function offerNotify(status) {
  $('notify-box').hidden = true;
  if (!token || !['PENDING_APPROVAL', 'APPROVED'].includes(status)) return;
  if (!swReg || !('PushManager' in window) || !('Notification' in window) || Notification.permission === 'denied') return;
  try {
    const key = await pushKey(); if (!key) return;
    const existing = await swReg.pushManager.getSubscription();
    // Aparelho que já aceitou avisos: inscreve este convite sem perguntar de novo.
    if (existing && Notification.permission === 'granted') { await subscribe(key, existing); $('notify-on').hidden = false; return; }
    if (status !== 'PENDING_APPROVAL') return;
    $('notify-box').hidden = false;
    $('notify-btn').onclick = async () => {
      try {
        if ((await Notification.requestPermission()) !== 'granted') { msg('Avisos não autorizados neste aparelho.', true); return; }
        await subscribe(key, await swReg.pushManager.getSubscription());
        $('notify-box').hidden = true; $('notify-on').hidden = false; msg('');
      } catch (err) { msg(err.message, true); }
    };
  } catch { /* sem aviso: a página continua mostrando o estado */ }
}

function setupInstall() {
  if (standalone) return;
  if (isIos) {
    $('install-text').textContent = 'No iPhone, toque em Compartilhar e depois em "Adicionar à Tela de Início". Assim você acompanha a visita e recebe o aviso de aprovação.';
    $('install-box').hidden = false;
    return;
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    $('install-box').hidden = false; $('install-btn').hidden = false;
    $('install-btn').onclick = async () => { e.prompt(); await e.userChoice.catch(() => null); $('install-box').hidden = true; };
  });
  window.addEventListener('appinstalled', () => { $('install-box').hidden = true; });
}

function setup(inv) {
  $('intro').textContent = `${inv.residentName} convidou você. Preencha o cadastro para liberar a entrada.`;
  if (inv.type === 'PROVIDER') $('company-box').hidden = false;
  if (inv.allowVehicle) $('plate-box').hidden = false;
  const today = new Date(); const t = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
  $('date').min = t > inv.validFrom ? t : inv.validFrom; $('date').max = inv.validUntil;
  $('date').value = $('date').min;
  $('form').hidden = false;
}

// Reduz a foto no navegador até caber no limite (JPEG).
async function toJpeg(file, maxBytes, maxSide) {
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  for (let attempt = 0; attempt < 8; attempt++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    for (const q of [0.9, 0.8, 0.7, 0.6, 0.5, 0.4]) {
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= maxBytes) return blob;
    }
    scale *= 0.8;
  }
  throw new Error('Não foi possível reduzir a foto. Tente outra.');
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = reject; r.readAsDataURL(blob);
});

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('send'); btn.disabled = true; msg('Enviando…');
  try {
    const face = await toJpeg($('face').files[0], FACE_MAX, 720);
    const doc = await toJpeg($('doc').files[0], DOC_MAX, 1600);
    const res = await fetch(API + '/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: $('name').value, surname: $('surname').value, phone: $('phone').value, email: $('email').value,
        document: $('document').value, company: $('company').value, plate: $('plate').value, visitDate: $('date').value,
        faceBase64: await toBase64(face), documentBase64: await toBase64(doc), lgpdConsent: $('lgpd').checked, saveConsent: $('save').checked,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Não foi possível enviar.');
    msg('');
    const inv = await load(); if (inv && inv.visit) showVisit(inv.visit);
  } catch (err) { msg(err.message, true); btn.disabled = false; }
});

(async () => {
  if ('serviceWorker' in navigator) swReg = await navigator.serviceWorker.register('/v/sw.js', { scope: '/v/' }).catch(() => null);
  setupInstall();
  if (!token) return showHome();
  if (readVisits().some((v) => v.token !== token)) $('home-link').hidden = false;
  try {
    const inv = await load(); if (!inv) return;
    if (inv.visit) {
      showVisit(inv.visit);
      if (inv.visit.status === 'PENDING_APPROVAL') {
        const timer = setInterval(async () => { const i = await load().catch(() => null); if (i && i.visit && i.visit.status !== 'PENDING_APPROVAL') { clearInterval(timer); showVisit(i.visit); } }, 20000);
      }
      return;
    }
    if (inv.state === 'EXPIRED') return showStatus('Convite vencido', 'Peça um novo convite ao morador.');
    if (inv.state === 'CANCELLED') return showStatus('Convite cancelado', 'O morador cancelou este convite.');
    setup(inv);
  } catch {
    const last = readVisits().find((v) => v.token === token);
    if (last && last.visitDate && last.status) showVisit({ status: last.status, visitDate: last.visitDate, name: '' });
    msg(navigator.onLine === false ? 'Sem internet. Mostrando o último estado conhecido.' : 'Não foi possível carregar o convite. Tente novamente.', true);
  }
})();
