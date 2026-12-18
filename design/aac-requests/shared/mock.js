/* AAC screening requests: clickable mockup. Made-up people and times only (SKILL.md §1.3).
   One file for the three options; <body data-option="a|b|c"> picks the option.
   Scene in the hash (#p-form); ?shot=1 hides the controls and the device frame for screenshots. */
(() => {
const OPT = document.body.dataset.option;
const SHOT = /shot=1/.test(location.search) || window.__SHOT === true;
if (SHOT) document.body.classList.add('shot');

const P = {
  chevl:'<path d="M15 6l-6 6 6 6"/>', chevr:'<path d="M9 6l6 6-6 6"/>', menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
  cal:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', plus:'<path d="M12 5v14M5 12h14"/>',
  users:'<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.5a3.2 3.2 0 0 1 0 6.2M17.5 14a6 6 0 0 1 3.5 5.5"/>',
  check:'<circle cx="12" cy="12" r="9.5"/><path d="M7.5 12.5l3 3 6-6.5"/>', tick:'<path d="M6 12.5l4 4 8-9"/>', clock:'<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.5 2"/>',
  info:'<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6M12 7.5v.1"/>', alert:'<path d="M12 3l10 18H2zM12 10v5M12 18v.1"/>',
  chat:'<path d="M12 3C6.8 3 3 6.6 3 11.2c0 2.5 1.1 4.6 3 6.1V21l3.3-1.8c.9.3 1.8.4 2.7.4 5.2 0 9-3.6 9-8.2S17.2 3 12 3z"/>',
  phone:'<path d="M6.6 3h3l1.5 4.5-2.2 1.4a11 11 0 0 0 6.2 6.2l1.4-2.2L21 14.4v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.2 2 2 0 0 1 6.6 3z"/>',
  home:'<path d="M3.5 10.5L12 4l8.5 6.5V20a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/>', wallet:'<rect x="3" y="6" width="18" height="14" rx="2.5"/><path d="M3 10h18M16 15h2"/>',
  hand:'<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.8-2.4L4.5 15.6a1.6 1.6 0 0 1 2.4-2.1L8 14.6"/>',
  inbox:'<path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1.5 2.5h5L16 13h5"/>', eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7L11.5 6.8M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 6.5 12 13l8.5-6.5"/>', hist:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 8v4l3 2"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  out:'<path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M14.5 8l4 4-4 4M18.5 12H9.5"/>', x:'<circle cx="12" cy="12" r="9.5"/><path d="M9 9l6 6M15 9l-6 6"/>',
  doc:'<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>'};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const flag = (t) => `<span class="flag">${t}</span>`;
const SLP = (n) => flag('NEEDS SLP APPROVAL: ' + n), CL = (n) => flag('NEEDS CLINIC APPROVAL: ' + n), CO = (n) => flag('NEEDS COUNSEL REVIEW: ' + n), OP = (n) => flag('OPEN: ' + n);
const chip = (i, t, soft) => `<span class="chip${soft ? ' soft' : ''}">${ic(i)}${t}</span>`;

/* ---------- words that change by option ---------- */
const W = {
  a:{next:'The clinic reads each request, then calls or messages you to agree a time for the screening.',
     sent:'The clinic will read your request for Mika, then call or message you to agree a time. We’ll email you when the screening is booked.',
     steps:['Sent','The clinic reads it and contacts you','Screening booked'],
     staffLine:'Families asking for an AAC screening. Call or message the family, then book it or close it.'},
  b:{next:'The clinic reads each request, then offers you a few times to choose from.',
     sent:'The clinic will read your request for Mika, then offer you a few times. We’ll email you when the times are ready to choose.',
     steps:['Sent','The clinic offers times','You choose a time'],
     staffLine:'Families asking for an AAC screening. Offer each family a few times, or close the request.'},
  c:{next:'The clinic reads each request, then opens booking so you can choose a time yourself.',
     sent:'The clinic will read your request for Mika, then open booking for the screening. We’ll email you when you can book.',
     steps:['Sent','The clinic opens booking','You book a time'],
     staffLine:'Families asking for an AAC screening. Open booking for the family, book it for them, or close the request.'}}[OPT];
const NAME = {a:'Option A: the clinic books it for you',b:'Option B: the clinic offers times, you choose',c:'Option C: the clinic opens booking, you book'}[OPT];

/* ---------- shells ---------- */
const logo = (sub) => `<a class="logo" href="#0"><span class="mk">${ic('home')}</span><span><b>Love Faith Hope</b><small>${sub}</small></span></a>`;
function parent(main, cur = 'kids') {
  const nav = [['appts','cal','Appointments'],['book','plus','Book a session'],['kids','users','My children']];
  return `<div class="shell"><header class="s-top">${logo('Family portal')}<span class="menu-btn">${ic('menu')}Menu</span></header>
  <nav class="s-side" aria-label="Portal">${logo('Family portal')}${nav.map(([k, i, t]) => `<a class="nav" href="#0"${k === cur ? ' aria-current="page"' : ''}>${ic(i)}${t}</a>`).join('')}
  <div class="me"><p>Signed in as <b>Ana Halimbawa</b><br>Parent (sample)</p><a class="nav" href="#0">${ic('out')}Sign out</a></div></nav>
  <main class="s-main">${main}</main></div>`;
}
const WAITING_N = 3;
function staff(main) {
  const nav = [['home','Today'],['cal','My calendar'],['clock','Booking requests','3'],['chat','AAC screening',String(WAITING_N),1],['wallet','Payment proofs','4'],['link','Child links','2'],['mail','Emails not sent','1'],['users','Clients'],['hist','Session history'],['sun','Availability']];
  return `<div class="shell staff"><header class="s-top">${logo('Staff')}<span class="menu-btn">${ic('menu')}Menu</span></header>
  <nav class="s-side" aria-label="Staff">${logo('Staff')}${nav.map(([i, t, n, c]) => `<a class="nav" href="#0"${c ? ' aria-current="page"' : ''}>${ic(i)}${t}${n ? `<span class="n" aria-label="${n} waiting">${n}</span>` : ''}</a>`).join('')}
  <div class="me"><p>Signed in as <b>Liza T. (sample)</b><br>Clinic owner and therapist</p><a class="nav" href="#0">${ic('out')}Sign out</a></div></nav>
  <main class="s-main">${main}</main></div>`;
}
const draft = `<p class="mini" style="margin-top:28px;text-align:center"><b style="color:var(--peachink)">DRAFT mockup.</b> Made-up names, times and counts. No fees, PRC numbers or clinical notes.</p>`;
const help = `<p class="help">Need help? <a class="lnk" href="#0">Message us on Messenger</a> or <a class="lnk" href="#0">call the clinic</a>.</p>`;
const contact = (pri) => `<div class="acts"><a class="btn ${pri ? 'pri' : 'sec'} sm" href="#0">${ic('chat')}Message us on Messenger</a><a class="btn sec sm" href="#0">${ic('phone')}Call the clinic</a></div>`;
const go = (scene, label, cls = 'btn pri', extra = '') => `<a class="${cls}" href="#${scene}"${extra}>${label}</a>`;

/* ---------- parent: pieces ---------- */
const SENT = 'Sent Fri 18 Dec 2026.';
const track = (now) => `<ol class="track" aria-label="Where this request is">${W.steps.map((s, i) => {
  const st = i < now ? 'done' : i === now ? 'now' : '';
  return `<li class="${st}"><span class="dot">${i < now ? ic('tick') : i + 1}</span><span><b>${s}</b>${i === 0 ? `<span class="t">${SENT.replace('Sent ', '')}</span>` : ''}${st === 'now' ? '<span class="sr"> (this step now)</span>' : ''}</span></li>`;}).join('')}</ol>`;
const askLink = (k) => `<div class="aac">${go('p-form', `Ask for an AAC screening for ${k}`, 'lnk')}</div>`;
const sentWhat = `<details><summary class="lnk">See what you sent</summary><dl class="kv" style="margin-top:6px">
  <div><dt>Communicates by</dt><dd>Sounds, gestures, pointing</dd></div><div><dt>Board, app or device</dt><dd>No</dd></div>
  <div><dt>Online or face-to-face</dt><dd>Online</dd></div><div><dt>Languages at home</dt><dd>Filipino, Hokkien</dd></div>
  <div><dt>Anything else</dt><dd>“Weekday mornings are best.”</dd></div></dl></details>`;

function aacBlock(state) {
  const h = '<h3>AAC screening</h3>';
  if (state === 'waiting') return `<div class="aac"><div class="top">${h}${chip('clock', 'Waiting for clinic')}</div>${track(1)}<p>${W.next} ${CL('wording; no reply time is promised, clinic Q68')}</p>${sentWhat}<div class="acts">${go('p-withdraw', 'Withdraw request', 'lnk')}</div></div>`;
  if (state === 'booked') return `<div class="aac"><div class="top">${h}${chip('cal', 'Screening booked')}</div>${track(3)}<div class="nexts"><span>AAC Screening</span><b>Tue 12 Jan 2027, 10:00 to 11:00 AM</b><span>Online</span>${go('p-booked', 'See this appointment', 'lnk')}</div></div>`;
  if (state === 'pay') return `<div class="aac"><div class="top">${h}${chip('wallet', 'Waiting for payment')}</div><div class="nexts"><span>AAC Screening</span><b>Tue 12 Jan 2027, 10:00 to 11:00 AM</b><span>Online</span></div><p>To confirm this booking, pay the AAC Screening fee by GCash or bank transfer, then upload a screenshot of your payment. ${OP('S19, does the AAC Screening need payment? Default: no')}</p>${go('p-pay', 'Upload payment proof', 'btn pri wide')}</div>`;
  if (state === 'offered') return `<div class="aac"><div class="top">${h}${chip('hand', 'Choose a time')}</div>${track(2)}<p>The clinic offered 3 times for Mika’s screening. Choose the one that suits you. ${CL('wording')}</p>${go('p-choose', 'Choose a time', 'btn pri wide')}<div class="acts">${go('p-withdraw', 'Withdraw request', 'lnk')}</div></div>`;
  if (state === 'ready') return `<div class="aac"><div class="top">${h}${chip('hand', 'Ready to book')}</div>${track(2)}<p>The clinic has read your request. You can now book Mika’s AAC screening at a time that suits you. ${CL('wording')}</p>${go('p-book', 'Book Mika’s AAC screening', 'btn pri wide')}<div class="acts">${go('p-withdraw', 'Withdraw request', 'lnk')}</div></div>`;
  if (state === 'done') return `<div class="aac"><div class="top">${h}${chip('check', 'Screening done')}</div><p>Mika’s AAC screening is done. The therapist will talk with you about what comes next. ${SLP('wording')}</p></div>`;
  if (state === 'closed') return `<div class="aac"><div class="top">${h}${chip('info', 'Closed')}</div><p>This request is closed. If you’d still like an AAC screening for Mika, or have a question, message or call us. ${CL('neutral message, ADR 0023')}</p>${contact()}</div>`;
  return '';
}
const mika = (aac, next = true) => `<li class="card"><div class="top"><span class="ava" aria-hidden="true">M</span><h2>Mika H.</h2>${chip('check', 'Linked')}</div>
  ${next ? `<div class="nexts"><span>Next session</span><b>${aac === 'booked' || aac === 'pay' ? 'Tue 12 Jan 2027, 10:00 to 11:00 AM' : 'None booked'}</b>${aac === 'booked' || aac === 'pay' ? '<span>AAC Screening, online</span>' : ''}</div>` : ''}
  ${aac === 'booked' || aac === 'pay' || aac === 'waiting' || aac === 'offered' || aac === 'ready' ? '' : `<a class="btn sec" href="#0">Book for Mika</a>`}
  ${aac ? aacBlock(aac) : askLink('Mika')}</li>`;
const lia = (aac) => `<li class="card"><div class="top"><span class="ava" aria-hidden="true">L</span><h2>Lia H.</h2>${chip('clock', 'Waiting for clinic')}</div>
  <p>Sent Thu 17 Dec 2026. The clinic checks each request. You can book for Lia once the clinic confirms, and we’ll email you then.</p>
  <div class="acts"><a class="btn sec sm" href="#0">Edit Lia’s details</a><a class="lnk" href="#0">Withdraw request</a></div>
  ${aac ? aacBlock(aac).replace(/Mika/g, 'Lia') + `<p>${OP('§16.86: if the clinic links Lia to a record it already holds, this request leaves the parent’s view')}</p>` : askLink('Lia')}</li>`;
const banner = (t, b) => `<div class="box ok" role="status">${ic('check')}<div><b>${t}</b><p>${b}</p></div></div>`;
function kids(cards, ban = '') {
  return parent(`<div class="head"><h1>My children</h1><p>Children linked to your account, and any waiting for the clinic.</p></div>
  <div class="stack narrow">${ban}<ul class="stack" style="list-style:none;padding:0">${cards}</ul>${go('#0', `${ic('plus')}Add a child`, 'btn pri wide').replace('href="##0"', 'href="#0"')}</div>${help}`);
}

/* ---------- parent: the form ---------- */
const COMM = [['speech','Speaking'],['sounds','Sounds'],['gestures','Gestures or signs'],['pointing','Pointing'],['pictures','Pictures'],['device','A device or app'],['writing','Writing'],['other','Another way']];
const LANG = ['Filipino (Tagalog)','English','Hokkien','Bisaya','Bikol','Another language'];
function tiles(name, list, type, checked = [], one) {
  return `<div class="tiles${one ? ' one' : ''}">${list.map((x, i) => { const [v, t] = Array.isArray(x) ? x : [x, x]; const id = `${name}-${i}`;
    return `<div class="tile"><input type="${type}" name="${name}" id="${id}" value="${v}"${checked.includes(v) ? ' checked' : ''}><label for="${id}"><span>${t}</span></label></div>`; }).join('')}</div>`;
}
const errLine = (e) => e ? `<p class="err">${ic('alert')}<span>${e}</span></p>` : '';
function form(o = {}) {
  const v = o.v || {}; const e = o.e || {}; const who = o.who; const k = who === 'adult' ? 'the person' : 'Mika';
  const sum = Object.keys(e).length ? `<div class="box alert sum" role="alert" tabindex="-1">${ic('alert')}<div><b>Please check ${Object.keys(e).length} things</b><ul>${Object.values(e).map((x) => `<li><a href="#0">${x}</a></li>`).join('')}</ul></div></div>` : '';
  const safety = `<section class="safety" aria-labelledby="sf-h"><h2 id="sf-h" class="sr">Before you start</h2>
    <p>${ic('phone')}<span><strong>If an adult suddenly cannot speak, has slurred speech, a drooping face, or weakness in an arm or leg, call 911 or go to the nearest emergency room now. Do not wait for an appointment.</strong></span></p>
    <p>${ic('info')}<span>If a child is losing words or skills they already had, please contact us or your pediatrician promptly.</span></p>
    <span>${SLP('AAC safety text, booking rules §5, SKILL.md §16.32')}</span></section>`;
  const whoField = o.pick ? `<fieldset class="field"><legend>Who is the screening for?</legend>${tiles('who', [['mika','Mika H.'],['lia','Lia H. <small>Waiting for clinic</small>'],['adult','Me, or another adult']], 'radio', [who], 1)}
    ${who === 'adult' ? `<div class="reveal"><p><b>For an adult, please message or call us.</b> The clinic will set up the screening with you. ${OP('adults, SKILL.md §16.45, §16.35')}</p>${contact(true)}</div>` : ''}</fieldset>` : `<div class="who"><span class="ava" aria-hidden="true">M</span><span><span>Screening for</span><b>Mika H.</b></span></div>`;
  const rest = who === 'adult' ? '' : `
    <fieldset class="field"><legend>How does Mika mostly communicate now?</legend><p class="hint">Tick all that apply.</p>${errLine(e.comm)}${tiles('comm', COMM, 'checkbox', v.comm || [])}</fieldset>
    <fieldset class="field"><legend>Does Mika use a communication board, app or device now?</legend>${errLine(e.tool)}${tiles('tool', [['yes','Yes'],['no','No']], 'radio', [v.tool])}
      ${v.tool === 'yes' ? `<div class="reveal"><label for="tooln" style="font-weight:600">Which one? <span class="opt">(optional)</span></label><p class="hint">For example, a picture board or the name of an app. The therapist may ask you to bring it.</p><input class="input" id="tooln" maxlength="100" value="${v.tooln || ''}"></div>` : ''}</fieldset>
    <fieldset class="field"><legend>Online or face-to-face?</legend>${errLine(e.mode)}${tiles('mode', [['online','Online'],['f2f','Face-to-face <small>At the clinic in Binondo</small>'],['either','Either is fine']], 'radio', [v.mode])}<span>${SLP('both modes for the AAC Screening, booking rules §1A')}</span></fieldset>
    <fieldset class="field"><legend>Languages used at home</legend><p class="hint">Tick all that apply.</p>${errLine(e.lang)}${tiles('lang', LANG, 'checkbox', v.lang || [])}<span>${CL('language list')}</span></fieldset>
    <div class="field"><label for="note">Anything else you’d like us to know? <span class="opt">(optional)</span></label><p class="hint" id="note-h">For example, good days or times to call. Please don’t type a diagnosis or medical details here. The therapist asks about those later.</p><textarea class="input" id="note" maxlength="500" aria-describedby="note-h">${v.note || ''}</textarea><span class="mini">${(v.note || '').length} of 500 characters</span><span>${SLP('“don’t type medical details” line')}</span></div>
    <div class="box">${ic('phone')}<div><b>We’ll contact you</b><p>Ana Halimbawa<br>0917 000 0000<br>ana.h@example.invalid</p><a class="lnk" href="#0">Change my contact details</a></div></div>
    <p>${W.next} ${CL('wording')}</p>
    ${o.busy ? `<span class="btn pri wide" aria-disabled="true"><span class="spin" aria-hidden="true"></span>Sending…</span>` : go('p-sent', 'Send to the clinic', 'btn pri wide')}
    <p class="mini">We don’t save what you type until you send it. If you reload this page, you start again.</p>`;
  return parent(`<a class="back" href="#p-kids">${ic('chevl')}${o.pick ? 'Book a session' : 'My children'}</a>
   <div class="head"><h1>AAC screening${o.pick ? '' : ' for Mika'}</h1>
   <p>AAC means ways to communicate besides speaking, like pictures, signs, or an app or device. The screening helps the clinic plan the right support. It is not a test to pass or fail. ${SLP('explanation of AAC and the screening')}</p></div>
   <div class="stack narrow">${o.top || ''}${sum}${safety}<div class="form">${whoField}${rest}</div></div>${help}`, o.pick ? 'book' : 'kids');
}
const FULL = {comm:['sounds','gestures','pointing'],tool:'no',mode:'online',lang:['Filipino (Tagalog)','Hokkien'],note:'Weekday mornings are best.'};

/* ---------- parent: option pages ---------- */
function choose(taken) {
  const t = ['Mon 11 Jan 2027, 2:00 to 3:00 PM','Tue 12 Jan 2027, 10:00 to 11:00 AM','Thu 14 Jan 2027, 4:00 to 5:00 PM'];
  const list = taken ? t.filter((_, i) => i !== 1) : t;
  return parent(`<a class="back" href="#p-offered">${ic('chevl')}My children</a><div class="head"><h1>Choose a time for Mika’s screening</h1><p>AAC Screening, online, 1 hour. ${SLP('length, booking rules §1B')}</p></div>
  <div class="stack narrow">${taken ? `<div class="box alert" role="alert">${ic('alert')}<div><b>That time was just taken</b><p>Please choose one of the other times, or message us for more.</p></div></div>` : ''}
  <fieldset class="field"><legend>Times the clinic offered</legend>${tiles('slot', list.map((x) => [x, x]), 'radio', [taken ? '' : t[1]], 1)}</fieldset>
  <p class="mini">These times aren’t held for you. If one is taken before you choose, pick another. ${CL('wording')}</p>
  ${go('p-chosen', 'Book this time', 'btn pri wide')}
  <details><summary class="lnk">None of these times work for us</summary><div class="reveal"><p>Message or call us and we’ll find another time.</p>${contact()}</div></details></div>${help}`);
}
function book() {
  const days = [['Mon 11 Jan',['9:00 AM','2:00 PM']],['Tue 12 Jan',['10:00 AM']],['Thu 14 Jan',['9:00 AM','4:00 PM']]];
  return parent(`<a class="back" href="#p-ready">${ic('chevl')}My children</a><div class="head"><h1>Book Mika’s AAC screening</h1><p>1 hour with the therapist. ${SLP('length, booking rules §1B')}</p></div>
  <div class="stack narrow"><fieldset class="field"><legend>Online or face-to-face?</legend>${tiles('m2', [['online','Online'],['f2f','Face-to-face <small>Binondo</small>']], 'radio', ['online'])}</fieldset>
  <fieldset class="field"><legend>Choose a time</legend>${days.map(([d, ts]) => `<p style="font-weight:600;margin-top:6px">${d}</p>${tiles('t2', ts.map((x) => [d + x, x]), 'radio', ['Tue 12 Jan10:00 AM'])}`).join('')}</fieldset>
  <p class="mini">Next: the online session agreement, then check and book. This is the usual booking flow (design/parent-booking), with the service already chosen.</p>
  ${go('p-chosen', 'Continue with the time you chose', 'btn pri wide')}</div>${help}`, 'book');
}

/* ---------- staff ---------- */
const STAT = {a:['eye','In review'],b:['hand','Times offered'],c:['hand','Open to book']}[OPT];
function sList(o = {}) {
  const rows = [
    ['Mika H.', 'child, age 5', 'Ana H. (mother)', 'Fri 18 Dec', 'Online', chip('inbox', 'New', 1), ''],
    ['Kiko B.', 'child, age 9', 'Ben A. (father)', 'Tue 15 Dec', 'Either', chip(STAT[0], STAT[1], 1), ''],
    ['Joy D.', 'child, age 3', 'Carla D. (grandparent)', 'Mon 14 Dec', 'Face-to-face', chip('inbox', 'New', 1), `<br><span class="mini">${ic('link').replace('class="ic"', 'class="ic" style="width:16px;height:16px;vertical-align:-3px"')} Child not linked yet</span>`]];
  const body = o.empty ? `<div class="card narrow"><h2>No requests waiting</h2><p>New AAC screening requests from families show here.</p></div>`
    : `<table class="tbl"><thead><tr><th scope="col">Screening for</th><th scope="col">Family</th><th scope="col">Sent</th><th scope="col">Prefers</th><th scope="col">Status</th><th scope="col"><span class="sr">Open</span></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b>${r[0]}</b> ${r[1]}${r[6]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td><td>${r[5]}</td><td>${go('s-request', 'Open', 'btn pri sm', ` aria-label="Open the request for ${r[0]}"`)}</td></tr>`).join('')}</tbody></table>`;
  return staff(`<div class="head"><h1>AAC screening requests</h1><p>${W.staffLine}</p></div>
   ${o.closed ? banner('Request closed', `Reason kept: “We couldn’t reach the family.” Ana sees only that the request is closed. ${SLP('close reasons, ADR 0023')}`) + '<div style="height:16px"></div>' : ''}
   <nav class="tabs" aria-label="Requests"><a class="tab" href="#0"${o.empty ? '' : ' aria-current="page"'}>Waiting <span aria-hidden="true">${o.empty ? 0 : 3}</span></a><a class="tab" href="#0">Booked</a><a class="tab" href="#0">Closed</a></nav>${body}${draft}`);
}
const told = `<div class="card"><h2>What the family told us</h2><dl class="kv">
  <div><dt>Screening for</dt><dd>Mika H., age 5 (their child)</dd></div><div><dt>Communicates by</dt><dd>Sounds, gestures, pointing</dd></div>
  <div><dt>Uses a board, app or device</dt><dd>No</dd></div><div><dt>Prefers</dt><dd>Online</dd></div>
  <div><dt>Languages at home</dt><dd>Filipino (Tagalog), Hokkien</dd></div><div><dt>Anything else</dt><dd>“Weekday mornings are best.”</dd></div></dl>
  <p class="mini">${ic('eye').replace('class="ic"', 'class="ic" style="width:16px;height:16px;vertical-align:-3px"')} Opening this request is recorded in the access log.</p></div>`;
const staffSafety = `<section class="safety"><p>${ic('alert')}<span><strong>If the note describes a sudden change.</strong> If it suggests an adult suddenly can’t speak, has slurred speech, a drooping face or arm weakness, call the family now and tell them to call 911 or go to the nearest emergency room. If a child is losing words or skills they already had, ask the family to contact their pediatrician promptly.</span></p><span>${SLP('staff safety prompt')}</span></section>`;
const closeBox = `<h3 style="margin-top:6px">Or close it, with a reason</h3><fieldset class="field"><legend class="sr">Reason for closing</legend>${tiles('why', [['asked','The family asked us to close it'],['reach','We couldn’t reach the family'],['twice','Sent twice, the other request is kept'],['other','Other']], 'radio', [], 1)}</fieldset>
  ${go('s-closed', 'Close request', 'btn sec wide')}<p class="mini">Ana sees only that the request is closed, never the reason. ${SLP('close reasons, ADR 0023')}</p>`;
function sRequest() {
  const act = {
    a:`${go('s-offer', `${ic('cal')}Book the screening`, 'btn pri wide')}<p class="mini">Call or message the family first to agree a time. ${CL('wording')}</p><a class="lnk" href="#0">Mark as in review</a>`,
    b:`${go('s-offer', `${ic('cal')}Offer times`, 'btn pri wide')}<p class="mini">Choose 2 or 3 free times. Ana picks one in the portal.</p><a class="lnk" href="#0">Book it for them instead</a>`,
    c:`${go('s-offer', `${ic('hand')}Let the family book`, 'btn pri wide')}<p class="mini">Ana can then book any free AAC Screening time for Mika in the portal.</p><a class="btn sec wide" href="#0">Book it for them</a>`}[OPT];
  return staff(`<a class="back" href="#s-list">${ic('chevl')}All AAC requests</a><div class="head"><h1>AAC screening for Mika H.</h1><p>Sent Fri 18 Dec 2026, 8:14 PM by Ana H. (mother) ${chip('inbox', 'New', 1)}</p></div>
   <div class="cols"><div class="stack">${told}${staffSafety}</div>
   <div class="stack"><div class="card"><h2>Contact</h2><dl class="kv"><div><dt>Name</dt><dd>Ana Halimbawa</dd></div><div><dt>Email</dt><dd>ana.h@example.invalid</dd></div><div><dt>Phone</dt><dd><a class="lnk" href="#0">Show phone number</a></dd></div></dl><p class="mini">Showing the number is recorded in the access log.</p></div>
   <div class="card">${act}${closeBox}</div></div></div>${draft}`);
}
function sOffer() {
  const slots = (type, sel) => { const d = [['Mon 11 Jan',['9:00 AM','2:00 PM']],['Tue 12 Jan',['10:00 AM','3:00 PM']],['Thu 14 Jan',['9:00 AM','4:00 PM']]];
    return `<div class="cal">${d.map(([day, ts]) => `<div class="day"><b>${day}</b>${tiles('s' + day.replace(/\W/g, ''), ts.map((t) => [day + ' ' + t, t]), type, sel, 1)}</div>`).join('')}</div>`; };
  const mode = `<fieldset class="field"><legend>Online or face-to-face?</legend><p class="hint">Ana prefers online.</p>${tiles('sm', [['online','Online'],['f2f','Face-to-face']], 'radio', ['online'])}</fieldset>`;
  const pay = `<p class="mini">${ic('wallet').replace('class="ic"', 'class="ic" style="width:16px;height:16px;vertical-align:-3px"')} Payment: not needed for the AAC Screening (clinic setting). ${OP('S19')}</p>`;
  const body = {
    a:`<div class="head"><h1>Book Mika’s AAC screening</h1><p>For Ana H.’s child Mika H., from the request sent Fri 18 Dec. 1 hour.</p></div>
      <div class="cols"><div class="card">${mode}<fieldset class="field"><legend>Day and time</legend>${slots('radio', ['Tue 12 Jan 10:00 AM'])}</fieldset></div>
      <div class="card"><h2>Check and book</h2><dl class="kv"><div><dt>Client</dt><dd>Mika H.</dd></div><div><dt>Service</dt><dd>AAC Screening</dd></div><div><dt>When</dt><dd>Tue 12 Jan 2027, 10:00 to 11:00 AM</dd></div><div><dt>Mode</dt><dd>Online</dd></div></dl>${pay}
      ${go('s-list', 'Book and email the family', 'btn pri wide')}<p class="mini">The request moves to Booked. Ana gets the usual booking email and sees the screening on Mika’s card.</p></div></div>`,
    b:`<div class="head"><h1>Offer times to Ana</h1><p>For Mika H.’s AAC screening. Choose 2 or 3 times. 1 hour each.</p></div>
      <div class="cols"><div class="card">${mode}<fieldset class="field"><legend>Free times</legend>${slots('checkbox', ['Mon 11 Jan 2:00 PM','Tue 12 Jan 10:00 AM','Thu 14 Jan 4:00 PM'])}</fieldset></div>
      <div class="card"><h2>3 times chosen</h2><ul style="padding-left:20px"><li>Mon 11 Jan, 2:00 PM</li><li>Tue 12 Jan, 10:00 AM</li><li>Thu 14 Jan, 4:00 PM</li></ul>
      <p class="mini">The times aren’t held. If someone else books one first, Ana chooses another. Offers you don’t take back stay open until Ana books or you close the request.</p>${pay}
      ${go('s-list', 'Send these times', 'btn pri wide')}<p class="mini">Ana gets an email that there is an update, with no times or names in it, and chooses in the portal.</p></div></div>`,
    c:`<div class="head"><h1>Let Ana book Mika’s screening?</h1><p>Ana can then book an AAC Screening for Mika at any free time in your Availability.</p></div>
      <div class="cols"><div class="card">${mode.replace('Online or face-to-face?', 'Which modes may Ana choose?').replace("tiles('sm'", "tiles('sm'")}
      <div class="quote"><b>What Ana sees on Mika’s card</b><p>Ready to book. “The clinic has read your request. You can now book Mika’s AAC screening at a time that suits you.” [Book Mika’s AAC screening]</p></div></div>
      <div class="card"><h2>Open booking</h2>${pay}${go('s-list', 'Open booking for Ana', 'btn pri wide')}<p class="mini">The request shows “Open to book” until Ana books. Then it moves to Booked by itself. You can still book it for them.</p></div></div>`}[OPT];
  return staff(`<a class="back" href="#s-request">${ic('chevl')}Mika H.’s request</a>${body}${draft}`);
}
function sAppt() {
  return staff(`<a class="back" href="#0">${ic('chevl')}My calendar</a><div class="head"><h1>AAC Screening, Mika H.</h1><p>Tue 12 Jan 2027, 10:00 to 11:00 AM, online ${chip('check', 'Confirmed', 1)}</p></div>
   <div class="cols"><div class="stack"><details class="card" open><summary class="lnk">From the screening request</summary><dl class="kv">
   <div><dt>Communicates by</dt><dd>Sounds, gestures, pointing</dd></div><div><dt>Uses a board, app or device</dt><dd>No</dd></div><div><dt>Languages at home</dt><dd>Filipino (Tagalog), Hokkien</dd></div><div><dt>Anything else</dt><dd>“Weekday mornings are best.”</dd></div></dl></details></div>
   <div class="card"><h2>Record this session</h2><fieldset class="field"><legend class="sr">Attendance</legend>${tiles('att', [['yes','Attended'],['no','Did not attend']], 'radio', [], 1)}</fieldset>
   <a class="btn pri wide" href="#0">Save</a><p class="mini">Marking it attended completes the screening, and AAC Intervention can then be booked for Mika. No result is recorded (SKILL.md §5.21).</p></div></div>${draft}`);
}

/* ---------- scenes ---------- */
const S = [
  ['p-kids', 'p', 'Parent: My children, where a request starts', () => kids(mika() + lia())],
  ['p-form', 'p', 'Parent: the request form (from Mika’s card)', () => form()],
  ['p-form-filled', 'p', 'Parent: form filled in', () => form({v:{...FULL, tool:'yes', tooln:'Picture board'}})],
  ['p-form-pick', 'p', 'Parent: form from the Book page, for an adult', () => form({pick:1, who:'adult'})],
  ['p-errors', 'p', 'Parent: sent with nothing ticked', () => form({e:{comm:'Tick at least one way Mika communicates.', tool:'Choose yes or no.', mode:'Choose online, face-to-face or either.', lang:'Tick at least one language.'}})],
  ['p-sending', 'p', 'Parent: sending', () => form({v:FULL, busy:1})],
  ['p-unsure', 'p', 'Parent: not sure it was sent', () => form({v:FULL, top:`<div class="box alert" role="alert">${ic('alert')}<div><b>We couldn’t tell if this was sent</b><p>The connection dropped or something went wrong on our side. What you typed is still here. Check your signal or Wi-Fi, then try again. We won’t send it twice.</p><a class="btn pri sm" href="#p-sent">Try sending again</a></div></div>`})],
  ['p-dup', 'p', 'Parent: Mika already has a request waiting', () => form({v:FULL, top:`<div class="box alert" role="alert">${ic('info')}<div><b>Mika already has an AAC screening request</b><p>You don’t need to send another. You can see it on Mika’s card. ${OP('one open request per child, O7')}</p><a class="btn sec sm" href="#p-waiting">See my children</a></div></div>`})],
  ['p-sent', 'p', 'Parent: sent', () => kids(mika('waiting') + lia(), banner('Sent to the clinic', `${W.sent} <span lang="fil">Salamat po!</span> ${CL('wording')}`))],
  ['p-waiting', 'p', 'Parent: waiting for the clinic', () => kids(mika('waiting') + lia())],
  ['p-waiting-lia', 'p', 'Parent: request for a child still waiting for a link', () => kids(mika() + lia('waiting'))],
  ['p-withdraw', 'p', 'Parent: withdraw, confirm', () => parent(`<a class="back" href="#p-waiting">${ic('chevl')}My children</a><div class="stack narrow"><div class="head"><h1>Withdraw the AAC screening request for Mika?</h1><p>The clinic won’t look at it any more. You can ask again later. ${CL('wording')}</p></div><a class="btn pri wide" href="#p-withdrawn">Withdraw request</a><a class="btn sec wide" href="#p-waiting">Keep the request</a></div>`)],
  ['p-withdrawn', 'p', 'Parent: withdrawn', () => kids(mika() + lia(), banner('Request withdrawn', 'The clinic won’t look at it any more.'))],
  ...(OPT === 'a' ? [
    ['p-booked', 'p', 'A. Parent: the clinic booked the screening', () => kids(mika('booked') + lia(), banner('Your AAC screening is booked', 'Mika’s AAC Screening, Tue 12 Jan 2027, 10:00 to 11:00 AM, online. We emailed you the details.'))],
    ['p-pay', 'p', 'A. Parent: booked, the clinic asks for payment (if S19 says so)', () => kids(mika('pay') + lia())]] : []),
  ...(OPT === 'b' ? [
    ['p-offered', 'p', 'B. Parent: times offered', () => kids(mika('offered') + lia())],
    ['p-choose', 'p', 'B. Parent: choose a time', () => choose()],
    ['p-taken', 'p', 'B. Parent: the time was just taken', () => choose(1)],
    ['p-chosen', 'p', 'B. Parent: booked', () => kids(mika('booked') + lia(), banner('Your AAC screening is booked', 'Mika’s AAC Screening, Tue 12 Jan 2027, 10:00 to 11:00 AM, online. We emailed you the details. Salamat po!'))]] : []),
  ...(OPT === 'c' ? [
    ['p-ready', 'p', 'C. Parent: ready to book', () => kids(mika('ready') + lia())],
    ['p-book', 'p', 'C. Parent: book the screening', () => book()],
    ['p-chosen', 'p', 'C. Parent: booked', () => kids(mika('booked') + lia(), banner('Your AAC screening is booked', 'Mika’s AAC Screening, Tue 12 Jan 2027, 10:00 to 11:00 AM, online. We emailed you the details. Salamat po!'))]] : []),
  ['p-done', 'p', 'Parent: screening done', () => kids(mika('done') + lia())],
  ['p-closed', 'p', 'Parent: the clinic closed the request', () => kids(mika('closed') + lia())],
  ['s-list', 's', 'Clinic: waiting requests', () => sList()],
  ['s-request', 's', 'Clinic: one request', () => sRequest()],
  ['s-offer', 's', {a:'A. Clinic: book the screening',b:'B. Clinic: offer times',c:'C. Clinic: open booking for the family'}[OPT], () => sOffer()],
  ['s-closed', 's', 'Clinic: request closed', () => sList({closed:1})],
  ['s-empty', 's', 'Clinic: nothing waiting', () => sList({empty:1})],
  ['s-appt', 's', 'Clinic: the screening appointment (therapist view)', () => sAppt()]];

const bar = document.getElementById('bar'), stage = document.getElementById('stage');
if (!SHOT) bar.innerHTML = `<div class="mock"><b>${NAME}</b><label>Screen <select id="pick">${S.map(([id, , t]) => `<option value="${id}">${t}</option>`).join('')}</select></label>
  <span class="note">Other options: <a href="../option-a/mockup.html">A</a> · <a href="../option-b/mockup.html">B</a> · <a href="../option-c/mockup.html">C</a></span></div>`;
function render() {
  const id = (location.hash || '#p-kids').slice(1);
  const sc = S.find((s) => s[0] === id) || S[0];
  stage.className = 'stage';
  stage.innerHTML = `<div class="frame ${sc[1] === 'p' ? 'phone' : 'laptop'}">${sc[3]()}</div>`;
  document.title = `${sc[2]} | AAC requests mockup (made-up data)`;
  const pk = document.getElementById('pick'); if (pk) pk.value = sc[0];
  const h = stage.querySelector('h1'); if (h && !SHOT) { h.tabIndex = -1; }
}
bar.addEventListener('change', (e) => { if (e.target.id === 'pick') location.hash = e.target.value; });
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
stage.addEventListener('click', (e) => { const a = e.target.closest('a[href="#0"]'); if (a) e.preventDefault(); });
render();
})();
