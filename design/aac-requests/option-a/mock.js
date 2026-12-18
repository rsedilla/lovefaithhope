/* AAC screening requests, option A (final, ADR 0052): clickable mockup. Made-up people and times only (SKILL.md §1.3).
   Standalone: ../shared/mock.js stays as history for options B and C.
   Scene in the hash (#p-form); ?shot=1 hides the controls and the device frame for screenshots.
   String IDs (AR-nn) refer to ../spec.md. */
(() => {
const SHOT = /shot=1/.test(location.search) || window.__SHOT === true;
if (SHOT) document.body.classList.add('shot');

const P = {
  chevl:'<path d="M15 6l-6 6 6 6"/>', menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
  cal:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', plus:'<path d="M12 5v14M5 12h14"/>',
  users:'<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.5a3.2 3.2 0 0 1 0 6.2M17.5 14a6 6 0 0 1 3.5 5.5"/>',
  check:'<circle cx="12" cy="12" r="9.5"/><path d="M7.5 12.5l3 3 6-6.5"/>', tick:'<path d="M6 12.5l4 4 8-9"/>', clock:'<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.5 2"/>',
  info:'<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6M12 7.5v.1"/>', alert:'<path d="M12 3l10 18H2zM12 10v5M12 18v.1"/>',
  chat:'<path d="M12 3C6.8 3 3 6.6 3 11.2c0 2.5 1.1 4.6 3 6.1V21l3.3-1.8c.9.3 1.8.4 2.7.4 5.2 0 9-3.6 9-8.2S17.2 3 12 3z"/>',
  phone:'<path d="M6.6 3h3l1.5 4.5-2.2 1.4a11 11 0 0 0 6.2 6.2l1.4-2.2L21 14.4v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.2 2 2 0 0 1 6.6 3z"/>',
  home:'<path d="M3.5 10.5L12 4l8.5 6.5V20a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/>', wallet:'<rect x="3" y="6" width="18" height="14" rx="2.5"/><path d="M3 10h18M16 15h2"/>',
  inbox:'<path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1.5 2.5h5L16 13h5"/>', eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7L11.5 6.8M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 6.5 12 13l8.5-6.5"/>', hist:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 8v4l3 2"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  out:'<path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M14.5 8l4 4-4 4M18.5 12H9.5"/>', redo:'<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
  wifi:'<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10.5 10.5 0 0 1 14 0M8.5 15.5a5.5 5.5 0 0 1 7 0M12 19v.1M3 3l18 18"/>'};
const ic = (n, s) => `<svg class="ic${s ? ' s' : ''}" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const flag = (t) => `<span class="flag">${t}</span>`;
const SLP = (n) => flag('NEEDS SLP APPROVAL: ' + n), CL = (n) => flag('NEEDS CLINIC APPROVAL: ' + n), OP = (n) => flag('OPEN: ' + n);
const chip = (i, t, soft) => `<span class="chip${soft ? ' soft' : ''}">${ic(i)}${t}</span>`;
const go = (scene, label, cls = 'btn pri', extra = '') => `<a class="${cls}" href="#${scene}"${extra}>${label}</a>`;
const box = (kind, icon, title, body, act = '') => `<div class="box ${kind}" role="${kind === 'ok' ? 'status' : 'alert'}" tabindex="-1">${ic(icon)}<div><b>${title}</b>${body ? `<p>${body}</p>` : ''}${act}</div></div>`;

/* ---------- shells ---------- */
const logo = (sub) => `<a class="logo" href="#0"><span class="mk">${ic('home')}</span><span><b>Love Faith Hope</b><small>${sub}</small></span></a>`;
function parent(main, cur = 'kids') {
  const nav = [['appts','cal','Appointments'],['book','plus','Book a session'],['kids','users','My children']];
  return `<div class="shell"><header class="s-top">${logo('Family portal')}<span class="menu-btn">${ic('menu')}Menu</span></header>
  <nav class="s-side" aria-label="Portal">${logo('Family portal')}${nav.map(([k, i, t]) => `<a class="nav" href="#0"${k === cur ? ' aria-current="page"' : ''}>${ic(i)}${t}</a>`).join('')}
  <div class="me"><p>Signed in as <b>Ana Halimbawa</b><br>Parent (sample)</p><a class="nav" href="#0">${ic('out')}Sign out</a></div></nav>
  <main class="s-main">${main}</main></div>`;
}
function staff(main, n = 4) {
  const nav = [['home','Today'],['cal','My calendar'],['clock','Booking requests','3'],['chat','AAC screening',n ? String(n) : '',1],['wallet','Payment proofs','4'],['link','Child links','2'],['mail','Emails not sent','1'],['users','Clients'],['hist','Session history'],['sun','Availability']];
  return `<div class="shell staff"><header class="s-top">${logo('Staff')}<span class="menu-btn">${ic('menu')}Menu</span></header>
  <nav class="s-side" aria-label="Staff">${logo('Staff')}${nav.map(([i, t, c, cur]) => `<a class="nav" href="#0"${cur ? ' aria-current="page"' : ''}>${ic(i)}${t}${c ? `<span class="n"><span aria-hidden="true">${c}</span><span class="sr">, ${c} waiting</span></span>` : ''}</a>`).join('')}
  <div class="me"><p>Signed in as <b>Liza T. (sample)</b><br>Clinic owner and therapist</p><a class="nav" href="#0">${ic('out')}Sign out</a></div></nav>
  <main class="s-main">${main}</main></div>`;
}
const draft = `<p class="mini" style="margin-top:28px;text-align:center"><b style="color:var(--peachink)">DRAFT mockup.</b> Made-up names, times and counts. No fees, PRC numbers or clinical notes.</p>`;
const help = `<p class="help">Need help? <a class="lnk" href="#0">Message us on Messenger</a> or <a class="lnk" href="#0">call the clinic</a>.</p>`;
const contact = (pri) => `<div class="acts"><a class="btn ${pri ? 'pri' : 'sec'} sm" href="#0">${ic('chat')}Message us on Messenger</a><a class="btn sec sm" href="#0">${ic('phone')}Call the clinic</a></div>`;

/* ---------- parent: My children with the AAC section ---------- */
const SENT = 'Fri 18 Dec 2026';
const SCR = 'Tue 12 Jan 2027, 10:00 to 11:00 AM';
const STEPS = ['Sent', 'The clinic reads it and contacts you', 'Screening booked'];
const track = (now) => `<ol class="track" aria-label="Where this request is">${STEPS.map((s, i) => {
  const st = i < now ? 'done' : i === now ? 'now' : '';
  return `<li class="${st}"><span class="dot">${i < now ? ic('tick') : i + 1}</span><span><b>${s}</b>${i === 0 ? `<span class="t">${SENT}</span>` : ''}${st === 'now' ? '<span class="sr"> (this step now)</span>' : ''}</span></li>`;}).join('')}</ol>`;
const askLink = (k) => `<div class="aac">${go('p-form', `Ask for an AAC screening for ${k}`, 'lnk')}<a class="lnk sub" href="#0" style="font-weight:500">What is AAC?</a></div>`;
const sentWhat = (open, waiting = true) => `<details${open ? ' open' : ''}><summary class="lnk" aria-expanded="${open ? 'true' : 'false'}">See what you sent</summary><dl class="kv" style="margin-top:6px">
  <div><dt>Sent</dt><dd>${SENT}</dd></div><div><dt>Communicates by</dt><dd>Sounds, gestures or signs, pointing</dd></div><div><dt>Board, app or device</dt><dd>No</dd></div>
  <div><dt>Online or face-to-face</dt><dd>Online</dd></div><div><dt>Languages at home</dt><dd>Filipino (Tagalog), Hokkien</dd></div>
  <div><dt>Anything else</dt><dd>“Weekday mornings are best.”</dd></div></dl>${waiting ? '<p class="mini" style="margin-top:8px">To change something, message us. Or withdraw this request and send a new one.</p>' : ''}</details>`;
const NEXT_LINE = 'The clinic reads each request, then calls or messages you to agree a time for the screening.';

function aacBlock(state, k = 'Mika', o = {}) {
  const h = '<h3>AAC screening</h3>';
  const top = (i, t) => `<div class="top">${h}${chip(i, t)}</div>`;
  const wd = `<div class="acts">${go('p-withdraw', 'Withdraw request', 'lnk')}</div>`;
  if (state === 'waiting' || state === 'again') return `<div class="aac">${top('clock', 'Waiting for clinic')}${state === 'again' ? `<p><b style="font-weight:600">The screening on Tue 12 Jan 2027 didn’t go ahead.</b> The clinic will call or message you to agree a new time. ${OP('§16.87, clinic Q79')}</p>` : ''}${track(1)}<p>${NEXT_LINE} ${CL('AR-50; no reply time, clinic Q68')}</p>${sentWhat(o.open)}${wd}</div>`;
  if (state === 'booked') return `<div class="aac">${top('cal', 'Screening booked')}${track(3)}<p>It’s ${k}’s next session, shown above.</p>${sentWhat(false, false)}</div>`;
  if (state === 'booked-later') return `<div class="aac">${top('cal', 'Screening booked')}${track(3)}<div class="nexts"><span>AAC Screening</span><b>${SCR}</b><span>Online</span><a class="lnk" href="#0" aria-label="See ${k}’s AAC screening appointment">See this appointment</a></div>${sentWhat(false, false)}</div>`;
  if (state === 'pay') return `<div class="aac">${top('wallet', 'Waiting for payment')}${track(3)}<p>It’s ${k}’s next session, shown above. To confirm this screening, please pay by GCash or bank transfer, then upload a screenshot of your payment. ${OP('S19, clinic Q41: does the AAC Screening need payment? Default: no')}</p>${go('#0', 'Upload payment proof', 'btn pri wide').replace('href="##0"', 'href="#0"')}</div>`;
  if (state === 'done') return `<div class="aac">${top('check', 'Screening done')}<p>${k}’s AAC screening is done. The therapist will talk with you about what comes next. ${SLP('AR-56, clinic Q77')}</p></div>`;
  if (state === 'closed') return `<div class="aac">${top('info', 'Closed')}<p>This request is closed. If you’d still like an AAC screening for ${k}, or have a question, message or call us. ${CL('AR-57, no reason ever shown')}</p>${contact()}</div>`;
  return '';
}
/* Mika: linked. "Book for Mika" stays in every state (fix 2); the date shows once (fix 1). */
function mika(aac, o = {}) {
  const nx = aac === 'booked' || aac === 'pay' ? [SCR, 'AAC Screening, online'] : aac === 'booked-later' ? ['Mon 4 Jan 2027, 9:00 to 10:00 AM', 'Parent Coaching, online'] : null;
  return `<li class="card"><div class="top"><span class="ava" aria-hidden="true">M</span><h2>Mika H.</h2>${chip('check', 'Linked')}</div>
  <div class="nexts"><span>Next session</span><b>${nx ? nx[0] : 'None booked'}</b>${nx ? `<span>${nx[1]}${aac === 'pay' ? ', waiting for payment' : ''}</span><a class="lnk" href="#0" aria-label="See Mika’s next appointment">See this appointment</a>` : ''}</div>
  <a class="btn sec" href="#0">Book for Mika</a>
  <details><summary class="lnk" aria-expanded="false">Mika’s details</summary></details>
  ${aac ? aacBlock(aac, 'Mika', o) : askLink('Mika')}</li>`;
}
const lia = (aac) => `<li class="card"><div class="top"><span class="ava" aria-hidden="true">L</span><h2>Lia H.</h2>${chip('clock', 'Waiting for clinic')}</div>
  <p>Sent Thu 17 Dec 2026. The clinic checks each request. You can book for Lia once the clinic confirms, and we’ll email you then.</p>
  <div class="acts"><a class="btn sec sm" href="#0">Edit Lia’s details</a><a class="lnk" href="#0">Withdraw request</a></div>
  ${aac ? aacBlock(aac, 'Lia').replace(/Mika/g, 'Lia') + `<p>${OP('§16.86: if the clinic links Lia to a record it already holds, this request leaves your view')}</p>` : askLink('Lia')}</li>`;
function kids(cards, ban = '') {
  return parent(`<div class="head"><h1 tabindex="-1">My children</h1><p>Children linked to your account, and any waiting for the clinic.</p></div>
  <div class="stack narrow">${ban}<ul class="stack" style="list-style:none;padding:0">${cards}</ul><a class="btn pri wide" href="#0">${ic('plus')}Add a child</a></div>${help}`);
}

/* ---------- parent: the form ---------- */
const COMM = [['speech','Speaking'],['sounds','Sounds'],['gestures','Gestures or signs'],['pointing','Pointing'],['pictures','Pictures'],['device','A device or app'],['writing','Writing'],['other','Another way']];
const LANG = ['Filipino (Tagalog)','English','Hokkien','Bisaya','Bikol','Another language'];
function tiles(name, list, type, checked = [], one, bad) {
  return `<div class="tiles${one ? ' one' : ''}${bad ? ' bad' : ''}">${list.map((x, i) => { const [v, t] = Array.isArray(x) ? x : [x, x]; const id = `${name}-${i}`;
    return `<div class="tile"><input type="${type}" name="${name}" id="${id}" value="${v}"${checked.includes(v) ? ' checked' : ''}${bad ? ` aria-invalid="true" aria-describedby="${name}-e"` : ''}><label for="${id}"><span>${t}</span></label></div>`; }).join('')}</div>`;
}
const errLine = (name, e) => e ? `<p class="err" id="${name}-e">${ic('alert')}<span>${e}</span></p>` : '';
const SAFETY = `<section class="safety" aria-labelledby="sf-h"><h2 id="sf-h" class="sr">Before you start</h2>
  <p>${ic('phone')}<span><strong>If an adult suddenly cannot speak, has slurred speech, a drooping face, or weakness in an arm or leg, call 911 or go to the nearest emergency room now. Do not wait for an appointment.</strong></span></p>
  <p>${ic('info')}<span>If a child is losing words or skills they already had, please contact us or your pediatrician promptly.</span></p>
  <span>${SLP('AR-16, booking rules §5')}</span></section>`;
const INTRO = `AAC means ways to communicate besides speaking, like pictures, signs, or an app or device. The screening helps the clinic plan the right support. It is not a test to pass or fail. ${SLP('AR-10, clinic Q75')}`;
function form(o = {}) {
  const v = o.v || {}; const e = o.e || {}; const who = o.who; const k = 'Mika';
  const n = Object.keys(e).length;
  const sum = n ? `<div class="box alert sum" role="alert" tabindex="-1">${ic('alert')}<div><b>Please check ${n} thing${n > 1 ? 's' : ''}</b><ul>${Object.values(e).map((x) => `<li><a href="#0">${x}</a></li>`).join('')}</ul></div></div>` : '';
  let whoField;
  if (o.pick) {
    const rev = who === 'adult' ? `<div class="reveal" role="status"><p><b style="font-weight:600">For an adult, please message or call us.</b> The clinic will set up the screening with you. ${OP('adults, §16.35, §16.45')}</p>${contact(true)}<a class="lnk" href="#0">Or use our request form</a></div>`
      : who === 'mika' && o.blocked ? `<div class="reveal" role="status"><p>Mika already has an AAC screening request, or one was answered recently. See it on Mika’s card.</p>${go('p-waiting', 'See my children', 'btn sec sm')}</div>` : '';
    whoField = `<fieldset class="field"><legend>Who is the screening for?</legend>${errLine('who', e.who)}${tiles('who', [['mika','Mika H.'],['lia','Lia H. <small>Waiting for clinic</small>'],['adult','Me, or another adult']], 'radio', [who], 1, !!e.who)}${rev}</fieldset>`;
  } else whoField = `<div class="who"><span class="ava" aria-hidden="true">M</span><span><span>Screening for</span><b>Mika H.</b></span></div>`;
  const showRest = o.pick ? who === 'mika' && !o.blocked : true;
  const rest = !showRest ? '' : o.loading ? `<div class="stack" aria-hidden="true"><div class="sk b"></div><div class="sk t"></div><div class="sk t"></div><div class="sk b"></div><div class="sk t"></div></div><p class="sr" role="status">Loading the form.</p>` : `
    <fieldset class="field"><legend>How does ${k} mostly communicate now?</legend><p class="hint">Tick all that apply.</p>${errLine('comm', e.comm)}${tiles('comm', COMM, 'checkbox', v.comm || [], 0, !!e.comm)}<span>${SLP('AR-17, clinic Q74')}</span></fieldset>
    <fieldset class="field"><legend>Does ${k} use a communication board, app or device now?</legend>${errLine('tool', e.tool)}${tiles('tool', [['yes','Yes'],['no','No']], 'radio', [v.tool], 0, !!e.tool)}
      ${v.tool === 'yes' ? `<div class="reveal"><label for="tooln" style="font-weight:600">Which one? <span class="opt">(optional)</span></label><p class="hint" id="tooln-h">For example, a picture board or the name of an app. The therapist may ask you to bring it.</p><input class="input" id="tooln" maxlength="100" autocomplete="off" aria-describedby="tooln-h" value="${v.tooln || ''}"></div>` : ''}</fieldset>
    <fieldset class="field"><legend>Online or face-to-face?</legend>${errLine('mode', e.mode)}${tiles('mode', [['online','Online'],['f2f','Face-to-face <small>At the clinic in Binondo</small>'],['either','Either is fine']], 'radio', [v.mode], 0, !!e.mode)}<span>${SLP('both modes, clinic Q78')}</span></fieldset>
    <fieldset class="field"><legend>Languages used at home</legend><p class="hint">Tick all that apply. Another language? You can name it in the note below.</p>${errLine('lang', e.lang)}${tiles('lang', LANG, 'checkbox', v.lang || [], 0, !!e.lang)}<span>${SLP('language list, clinic Q74')}</span></fieldset>
    <div class="field"><label for="note">Anything else you’d like us to know? <span class="opt">(optional)</span></label><p class="hint" id="note-h">For example, good days or times to call. Please don’t type a diagnosis or medical details here. The therapist asks about those later.</p><textarea class="input" id="note" maxlength="500" autocomplete="off" aria-describedby="note-h note-c">${v.note || ''}</textarea><span class="mini" id="note-c">${(v.note || '').length} of 500 characters</span><span>${SLP('AR-22')}</span></div>
    <div class="box">${ic('phone')}<div><b>We’ll contact you</b><p>Ana Halimbawa<br>0917 000 0000<br>ana.h@example.invalid</p><a class="lnk" href="#0">Change my contact details</a></div></div>
    <p>${NEXT_LINE} ${CL('AR-24')}</p>
    ${o.busy ? `<span class="btn pri wide" aria-disabled="true"><span class="spin" aria-hidden="true"></span>Sending…</span><p class="sr" role="status">Sending to the clinic.</p>` : go('p-sent', 'Send to the clinic', 'btn pri wide')}
    <p class="mini">We don’t save what you type until you send it. If you reload this page, you start again.</p>`;
  return parent(`<a class="back" href="#${o.pick ? 'p-start' : 'p-start'}">${ic('chevl')}${o.pick ? 'Book a session' : 'My children'}</a>
   <div class="head"><h1 tabindex="-1">AAC screening${o.pick ? '' : ' for Mika'}</h1><p>${INTRO}</p></div>
   <div class="stack narrow">${o.top || ''}${sum}${SAFETY}<div class="form">${whoField}${rest}</div></div>${help}`, o.pick ? 'book' : 'kids');
}
const FULL = {comm:['sounds','gestures','pointing'],tool:'no',mode:'online',lang:['Filipino (Tagalog)','Hokkien'],note:'Weekday mornings are best.'};

const notFound = () => parent(`<div class="head"><h1 tabindex="-1">My children</h1></div><div class="stack narrow">${box('alert', 'info', 'We couldn’t find that.', 'It may have changed. See your list for the latest.', go('p-start', 'See my children', 'btn sec sm'))}</div>${help}`);
function withdraw(top = '') {
  return parent(`<a class="back" href="#p-waiting">${ic('chevl')}My children</a><div class="stack narrow">${top}<div class="head"><h1 tabindex="-1">Withdraw the AAC screening request for Mika?</h1><p>The clinic won’t look at it any more. You can ask again later. ${CL('AR-70')}</p></div><a class="btn pri wide" href="#p-withdrawn">Withdraw request</a><a class="btn sec wide" href="#p-waiting">Keep the request</a></div>`);
}
const loadingKids = () => parent(`<div class="head"><h1 tabindex="-1">My children</h1><p>Children linked to your account, and any waiting for the clinic.</p></div>
  <div class="stack narrow" aria-hidden="true">${[1, 2].map(() => `<div class="card"><div class="top"><span class="ava"></span><div class="sk b"></div></div><div class="sk t"></div><div class="sk"></div><div class="sk" style="width:70%"></div></div>`).join('')}</div><p class="sr" role="status">Loading your children.</p>`);
const cancelPage = () => parent(`<a class="back" href="#0">${ic('chevl')}Appointment</a><div class="stack narrow"><div class="head"><h1 tabindex="-1">Cancel this session?</h1></div>
  <div class="nexts"><span>AAC Screening, online</span><b>${SCR}</b><span>Mika H.</span></div>
  <p>Your AAC screening request goes back to the clinic, and they will call or message you to agree a new time. If you no longer need the screening, you can withdraw the request on Mika’s card. ${CL('AR-80')} ${OP('§16.87, clinic Q79')}</p>
  <p class="mini">The rest of this page is the usual cancel page (design/parent-booking/spec.md).</p>
  <a class="btn pri wide" href="#p-again">Cancel this session</a><a class="btn sec wide" href="#0">Keep this session</a></div>`, 'appts');

/* ---------- staff ---------- */
const sic = (n) => ic(n, 1);
const ROWS = [
  {k:'Joy D.', age:'child, age 3', p:'Carla D. (grandparent)', sent:'Mon 14 Dec', mode:'Face-to-face', chip:chip('inbox', 'New', 1), note:`<span class="note">${sic('link')}<span>Child not linked yet. Check the child link first.</span></span>`, to:'s-unlinked'},
  {k:'Kiko B.', age:'child, age 9', p:'Ben A. (father)', sent:'Tue 15 Dec', mode:'Either', chip:chip('phone', 'Contacted', 1), note:'', to:'s-request'},
  {k:'Paolo R.', age:'teen, age 14', p:'Rosa R. (mother)', sent:'Wed 16 Dec', mode:'Online', chip:chip('redo', 'Didn’t go ahead, book again', 1), note:'<span class="note">Screening Mon 21 Dec</span>', to:'s-request'},
  {k:'Mika H.', age:'child, age 5', p:'Ana H. (mother)', sent:'Fri 18 Dec', mode:'Online', chip:chip('inbox', 'New', 1), note:'', to:'s-request'}];
function sList(o = {}) {
  const tab = o.tab || 'w';
  const rows = o.booked ? ROWS.filter((r) => r.k !== 'Mika H.') : ROWS;
  let body;
  if (o.loading) body = `<div class="card" aria-hidden="true">${[1, 2, 3].map(() => '<div class="sk t"></div>').join('')}</div><p class="sr" role="status">Loading the requests.</p>`;
  else if (o.error) body = `<div class="narrow">${box('alert', 'alert', 'The list didn’t load.', 'Nothing was changed. Check the connection, then try again.', go('s-list', 'Try again', 'btn sec sm'))}</div>`;
  else if (o.empty) body = `<div class="card narrow"><h2>No requests waiting.</h2><p>When a family asks for an AAC screening, it shows here.</p>${go('#0', 'Back to Today', 'btn sec sm').replace('href="##0"', 'href="#0"')}</div>`;
  else if (tab === 'b') body = `<table class="tbl"><thead><tr><th scope="col">Screening for</th><th scope="col">Family</th><th scope="col">Screening</th><th scope="col">Status</th><th scope="col"><span class="sr">Open</span></th></tr></thead><tbody>
      <tr><td><b>Mika H.</b> child, age 5</td><td>Ana H. (mother)</td><td>Tue 12 Jan 2027, 10:00 to 11:00 AM, online</td><td>${chip('cal', 'Booked', 1)}</td><td>${go('s-req-booked', 'Open', 'btn pri sm', ' aria-label="Open the request for Mika H."')}</td></tr>
      <tr><td><b>Nina C.</b> child, age 6</td><td>Lito C. (father)</td><td>Thu 14 Jan 2027, 4:00 to 5:00 PM, face-to-face</td><td>${chip('wallet', 'Waiting for payment', 1)}</td><td>${go('s-req-booked', 'Open', 'btn pri sm', ' aria-label="Open the request for Nina C."')}</td></tr></tbody></table>`;
  else if (tab === 'p') body = `<table class="tbl"><thead><tr><th scope="col">Screening for</th><th scope="col">Family</th><th scope="col">Outcome of the request</th><th scope="col"><span class="sr">Open</span></th></tr></thead><tbody>
      <tr><td><b>Tomas V.</b> child, age 4</td><td>Elena V. (mother)</td><td>${chip('check', 'Done', 1)} Thu 10 Dec</td><td>${go('s-request', 'Open', 'btn pri sm', ' aria-label="Open the request for Tomas V."')}</td></tr>
      <tr><td><b>Bea S.</b> child, age 8</td><td>Rico S. (father)</td><td>${chip('info', 'Closed', 1)} Mon 7 Dec<br><span class="mini">Reason: We couldn’t reach the family</span></td><td>${go('s-request', 'Open', 'btn pri sm', ' aria-label="Open the request for Bea S."')}</td></tr></tbody></table>`;
  else body = `<table class="tbl"><thead><tr><th scope="col">Screening for</th><th scope="col">Family</th><th scope="col">Sent</th><th scope="col">Prefers</th><th scope="col">Status</th><th scope="col"><span class="sr">Open</span></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b>${r.k}</b> ${r.age}${r.note}</td><td>${r.p}</td><td>${r.sent}</td><td>${r.mode}</td><td>${r.chip}</td><td>${go(r.to, 'Open', 'btn pri sm', ` aria-label="Open the request for ${r.k}"`)}</td></tr>`).join('')}</tbody></table>`;
  const n = o.empty ? 0 : o.booked ? 3 : 4;
  const cnt = o.loading || o.error ? '' : ` <span aria-hidden="true">${n}</span><span class="sr">, ${n} waiting</span>`;
  return staff(`<div class="head"><h1 tabindex="-1">AAC screening requests</h1><p>Families asking for an AAC screening. Call or message the family, then book the screening or close the request. Oldest first. ${CL('AR-102')}</p></div>
   ${o.ban ? o.ban + '<div style="height:16px"></div>' : ''}
   <nav class="tabs" aria-label="Requests"><a class="tab" href="#s-list"${tab === 'w' ? ' aria-current="page"' : ''}>Waiting${cnt}</a><a class="tab" href="#s-booked-tab"${tab === 'b' ? ' aria-current="page"' : ''}>Booked</a><a class="tab" href="#s-past-tab"${tab === 'p' ? ' aria-current="page"' : ''}>Past</a></nav>${body}${draft}`, n);
}
const told = (k = 'Mika H., age 5, child') => `<div class="card"><h2>What the family told us</h2><dl class="kv">
  <div><dt>Screening for</dt><dd>${k}</dd></div><div><dt>Communicates by</dt><dd>Sounds, gestures or signs, pointing</dd></div>
  <div><dt>Uses a board, app or device</dt><dd>No</dd></div><div><dt>Prefers</dt><dd>Online</dd></div>
  <div><dt>Languages at home</dt><dd>Filipino (Tagalog), Hokkien</dd></div><div><dt>Anything else</dt><dd>“Weekday mornings are best.”</dd></div></dl>
  <p class="mini">${sic('eye')} Opening this request is recorded.</p></div>`;
const staffSafety = `<section class="safety"><p>${ic('alert')}<span><strong>If the note describes a sudden change.</strong> If it suggests an adult suddenly can’t speak, has slurred speech, a drooping face or arm weakness, call the family now and tell them to call 911 or go to the nearest emergency room. If a child is losing words or skills they already had, ask the family to contact their pediatrician promptly.</span></p><span>${SLP('AR-122')}</span></section>`;
const REASONS = [['asked','The family asked us to close it'],['reach','We couldn’t reach the family'],['twice','Sent twice, the other request is kept'],['other','Other']];
const closeBox = (err, who = 'Ana') => `<h3 style="margin-top:6px">Or close it, with a reason</h3><fieldset class="field"><legend class="sr">Reason for closing</legend>${errLine('why', err ? 'Choose a reason.' : '')}${tiles('why', REASONS, 'radio', [], 1, err)}</fieldset>
  ${go('s-closed', 'Close request', 'btn sec wide')}<p class="mini">${who} sees only that the request is closed, never the reason. We email ${who} to sign in for an update. ${SLP('reason list, ADR 0023')}</p>`;
const contactCard = `<div class="card"><h2>Contact</h2><dl class="kv"><div><dt>Name</dt><dd>Ana Halimbawa</dd></div><div><dt>Email</dt><dd>ana.h@example.invalid</dd></div><div><dt>Phone</dt><dd><a class="lnk" href="#0">Show phone number</a></dd></div></dl><p class="mini">Showing the number is recorded.</p></div>`;
function sRequest(o = {}) {
  const k = o.k || 'Mika H.';
  let act;
  if (o.booked) act = `<h2>Booked</h2><p>Booked for ${SCR}, online.</p><a class="btn pri wide" href="#0">Open the appointment</a><p class="mini">To close this request, cancel the appointment first. The request then comes back here as waiting.</p>`;
  else if (o.unlinked) act = `<h2>Not linked yet</h2><p>Joy isn’t linked yet. Confirm the child link first, then book.</p><a class="btn pri wide" href="#0">Open the child link</a>${closeBox(false, 'Carla')}`;
  else act = `${go('s-book', `${ic('cal')}Book the screening`, 'btn pri wide')}<p class="mini">Call or message the family first to agree a time. ${CL('AR-124')}</p><a class="lnk" href="#0">Mark as contacted</a>${closeBox(o.err)}`;
  const top = o.err ? `<div class="sum box alert" role="alert" tabindex="-1">${ic('alert')}<div><b>Please check 1 thing</b><ul><li><a href="#0">Choose a reason.</a></li></ul></div></div>` : '';
  return staff(`<a class="back" href="#s-list">${ic('chevl')}All AAC requests</a><div class="head"><h1 tabindex="-1">AAC screening for ${k}</h1><p>Sent ${o.unlinked ? 'Mon 14 Dec 2026, 7:02 PM by Carla D. (grandparent)' : 'Fri 18 Dec 2026, 8:14 PM by Ana H. (mother)'} ${o.booked ? chip('cal', 'Booked', 1) : chip('inbox', 'New', 1)}</p></div>
   <div class="cols"><div class="stack">${o.unlinked ? told('Joy D., age 3, child').replace('<dd>Online</dd>', '<dd>Face-to-face</dd>') : told()}${staffSafety}</div>
   <div class="stack">${contactCard.replace(o.unlinked ? 'Ana Halimbawa' : '@@', 'Carla Dela Cruz').replace(o.unlinked ? 'ana.h@example.invalid' : '@@', 'carla.d@example.invalid')}${top}<div class="card">${act}</div></div></div>${draft}`, 4);
}
function race(title, body) {
  return staff(`<a class="back" href="#s-list">${ic('chevl')}All AAC requests</a><div class="head"><h1 tabindex="-1">AAC screening request</h1></div>
   <div class="narrow">${box('alert', 'info', title, body, go('s-list', 'All AAC requests', 'btn sec sm'))}</div>${draft}`, 3);
}
function sBook(o = {}) {
  const d = [['Mon 11 Jan',['9:00 AM','2:00 PM']],['Tue 12 Jan',['10:00 AM','3:00 PM']],['Thu 14 Jan',['9:00 AM','4:00 PM']]];
  const sel = o.taken ? [] : ['Tue 12 Jan 10:00 AM'];
  const slots = `<div class="cal">${d.map(([day, ts]) => `<div class="day"><b>${day}</b>${tiles('s' + day.replace(/\W/g, ''), ts.filter((t) => !(o.taken && day === 'Tue 12 Jan' && t === '10:00 AM')).map((t) => [day + ' ' + t, t]), 'radio', sel, 1)}</div>`).join('')}</div>`;
  const mode = `<fieldset class="field"><legend>Online or face-to-face?</legend><p class="hint">Ana prefers online.</p>${tiles('sm', [['online','Online'],['f2f','Face-to-face']], 'radio', ['online'])}</fieldset>`;
  const consent = `<div class="field"><div class="tile"><input type="checkbox" id="cs" ${o.taken ? '' : 'checked'}><label for="cs"><span>I read the online-session consent to Ana and she agreed.<small>Saved as recorded by staff, version 2027-01-v1 (sample).</small></span></label></div><a class="lnk" href="#0">Read the consent text</a><span>${SLP('consent text')}</span></div>`;
  const pay = `<p class="mini">${sic('wallet')} Payment: not needed for the AAC Screening (clinic setting). ${OP('S19')}</p>`;
  const when = o.taken ? '<dd>Choose a time</dd>' : `<dd>${SCR}</dd>`;
  return staff(`<a class="back" href="#s-request">${ic('chevl')}Mika H.’s request</a><div class="head"><h1 tabindex="-1">Book Mika’s AAC screening</h1><p>For Ana H.’s child Mika H., from the request sent Fri 18 Dec. 1 hour. ${SLP('length, booking rules §1B')}</p></div>
    ${o.taken ? `<div class="narrow" style="margin-bottom:16px">${box('alert', 'alert', 'That time was just taken.', 'Choose another time. Nothing was booked.')}</div>` : ''}
    <div class="cols"><div class="card">${mode}<fieldset class="field"><legend>Day and time</legend>${slots}<a class="lnk" href="#0">Show later days</a></fieldset>${consent}</div>
    <div class="card"><h2>Check and book</h2><dl class="kv"><div><dt>Client</dt><dd>Mika H.</dd></div><div><dt>Service</dt><dd>AAC Screening</dd></div><div><dt>When</dt>${when}</div><div><dt>Mode</dt><dd>Online</dd></div></dl>${pay}
    ${go('s-booked', 'Book and email the family', 'btn pri wide')}<p class="mini">The request moves to Booked. Ana gets the usual booking email and sees the screening on Mika’s card.</p></div></div>${draft}`, 4);
}
function sAppt() {
  return staff(`<a class="back" href="#0">${ic('chevl')}My calendar</a><div class="head"><h1 tabindex="-1">AAC Screening, Mika H.</h1><p>${SCR}, online ${chip('check', 'Confirmed', 1)}</p></div>
   <div class="cols"><div class="stack"><details class="card" open><summary class="lnk" aria-expanded="true">From the screening request</summary><dl class="kv">
   <div><dt>Communicates by</dt><dd>Sounds, gestures or signs, pointing</dd></div><div><dt>Uses a board, app or device</dt><dd>No</dd></div><div><dt>Languages at home</dt><dd>Filipino (Tagalog), Hokkien</dd></div><div><dt>Anything else</dt><dd>“Weekday mornings are best.”</dd></div></dl><p class="mini">${sic('eye')} Opening this is recorded. No contact details here.</p></details></div>
   <div class="card"><h2>Record this session</h2><fieldset class="field"><legend class="sr">Attendance</legend>${tiles('att', [['yes','Attended'],['no','Did not attend']], 'radio', [], 1)}</fieldset>
   <a class="btn pri wide" href="#0">Save</a><p class="mini">Marking it attended completes the screening. AAC Intervention can then be booked for Mika. No result is recorded.</p></div></div>${draft}`, 3);
}

/* ---------- scenes ---------- */
const ok = (t, b) => box('ok', 'check', t, b);
const S = [
  ['p-start', 'p', 'Parent: My children, where a request starts', () => kids(mika() + lia())],
  ['p-form', 'p', 'Parent: the form, from Mika’s card', () => form()],
  ['p-form-filled', 'p', 'Parent: the form, filled in', () => form({v:{...FULL, tool:'yes', tooln:'Picture board'}})],
  ['p-pick', 'p', 'Parent: from the Book page, who is it for', () => form({pick:1})],
  ['p-pick-adult', 'p', 'Parent: from the Book page, for an adult', () => form({pick:1, who:'adult'})],
  ['p-pick-blocked', 'p', 'Parent: from the Book page, a child who already has a request', () => form({pick:1, who:'mika', blocked:1})],
  ['p-errors', 'p', 'Parent: sent with nothing answered', () => form({e:{comm:'Tick at least one way Mika communicates.', tool:'Choose yes or no.', mode:'Choose online, face-to-face or either.', lang:'Tick at least one language.'}})],
  ['p-sending', 'p', 'Parent: sending', () => form({v:FULL, busy:1})],
  ['p-unsure', 'p', 'Parent: not sure it was sent', () => form({v:FULL, top:box('alert', 'alert', 'We couldn’t tell if this was sent.', 'The connection dropped or something went wrong on our side. What you typed is still here. Check your signal or Wi-Fi, then try again. We won’t send it twice.', go('p-sent', 'Try sending again', 'btn pri sm'))})],
  ['p-dup', 'p', 'Parent: Mika already has a request (O7)', () => form({v:FULL, top:box('alert', 'info', 'Mika already has an AAC screening request.', 'You don’t need to send another. You can see it on Mika’s card.', go('p-waiting', 'See my children', 'btn sec sm'))})],
  ['p-offline', 'p', 'Parent: offline with the form open', () => form({v:FULL, top:box('alert', 'wifi', 'You’re offline.', 'What you typed is still here. Send it when you’re back online.')})],
  ['p-form-loading', 'p', 'Parent: the form loading (safety lines already shown)', () => form({loading:1})],
  ['p-form-error', 'p', 'Parent: the form could not load', () => parent(`<a class="back" href="#p-start">${ic('chevl')}My children</a><div class="head"><h1 tabindex="-1">AAC screening</h1><p>${INTRO}</p></div><div class="stack narrow">${box('alert', 'alert', 'We couldn’t load the form.', 'Check your signal or Wi-Fi, then try again.', go('p-form', 'Try again', 'btn sec sm'))}${SAFETY}</div>${help}`)],
  ['p-sent', 'p', 'Parent: sent, waiting (Book for Mika kept)', () => kids(mika('waiting') + lia(), ok('Sent to the clinic.', `The clinic will read your request for Mika, then call or message you to agree a time. We’ll email you when the screening is booked. <span lang="fil">Salamat po!</span> ${CL('AR-41')}`))],
  ['p-waiting', 'p', 'Parent: waiting, see what you sent', () => kids(mika('waiting', {open:1}) + lia())],
  ['p-withdraw', 'p', 'Parent: withdraw, confirm', () => withdraw()],
  ['p-withdraw-answered', 'p', 'Parent: withdraw, the clinic already answered', () => parent(`<a class="back" href="#p-start">${ic('chevl')}My children</a><div class="head"><h1 tabindex="-1">Withdraw request</h1></div><div class="stack narrow">${box('alert', 'info', 'The clinic has already answered this request.', 'So it can’t be withdrawn here. See Mika’s card for the latest, or message us.', go('p-booked', 'See my children', 'btn sec sm'))}</div>${help}`)],
  ['p-withdraw-unsure', 'p', 'Parent: withdraw, no clear answer', () => withdraw(box('alert', 'alert', 'We couldn’t tell if the request was withdrawn.', 'Check your signal or Wi-Fi, then try again.', go('p-withdrawn', 'Try withdrawing again', 'btn pri sm')))],
  ['p-withdrawn', 'p', 'Parent: withdrawn', () => kids(mika() + lia(), ok('Request withdrawn.', 'The clinic won’t look at it any more.'))],
  ['p-booked', 'p', 'Parent: booked, the screening is the next session (date once)', () => kids(mika('booked') + lia())],
  ['p-booked-later', 'p', 'Parent: booked, another session comes first', () => kids(mika('booked-later') + lia())],
  ['p-pay', 'p', 'Parent: booked, waiting for payment (if S19 says so)', () => kids(mika('pay') + lia())],
  ['p-cancel', 'p', 'Parent: cancelling the screening (line added to the cancel page)', () => cancelPage()],
  ['p-again', 'p', 'Parent: the screening didn’t go ahead, waiting again', () => kids(mika('again') + lia())],
  ['p-done', 'p', 'Parent: screening done', () => kids(mika('done') + lia())],
  ['p-closed', 'p', 'Parent: closed, the neutral message', () => kids(mika('closed') + lia())],
  ['p-lia', 'p', 'Parent: a request for a child still waiting (O4)', () => kids(mika() + lia('waiting'))],
  ['p-kids-loading', 'p', 'Parent: My children loading', () => loadingKids()],
  ['p-kids-error', 'p', 'Parent: My children could not load', () => parent(`<div class="head"><h1 tabindex="-1">My children</h1></div><div class="stack narrow">${box('alert', 'alert', 'We couldn’t load your children.', 'Check your signal or Wi-Fi, then try again.', go('p-start', 'Try again', 'btn sec sm'))}</div>${help}`)],
  ['p-notfound', 'p', 'Parent: not found (also another family’s ID)', () => notFound()],
  ['s-list', 's', 'Clinic: waiting requests, oldest first', () => sList()],
  ['s-request', 's', 'Clinic: one request', () => sRequest()],
  ['s-close-error', 's', 'Clinic: close with no reason chosen', () => sRequest({err:1})],
  ['s-unlinked', 's', 'Clinic: a request for a child not linked yet', () => sRequest({unlinked:1, k:'Joy D.'})],
  ['s-book', 's', 'Clinic: book the screening', () => sBook()],
  ['s-book-taken', 's', 'Clinic: that time was just taken', () => sBook({taken:1})],
  ['s-booked', 's', 'Clinic: booked, back on the list', () => sList({booked:1, ban:ok('Screening booked for Mika.', 'Tue 12 Jan 2027, 10:00 to 11:00 AM, online. We’ll email Ana the booking.')})],
  ['s-closed', 's', 'Clinic: request closed', () => sList({booked:1, ban:ok('Request closed.', `Reason kept: We couldn’t reach the family. We’ll email Ana to sign in for an update. The email doesn’t name Mika or give the reason. ${SLP('reason list, ADR 0023')}`)})],
  ['s-withdrawn', 's', 'Clinic: the parent withdrew meanwhile', () => race('Ana H. withdrew this request.', 'Nothing was booked or closed, and there is nothing left to do.')],
  ['s-answered', 's', 'Clinic: already answered in another tab', () => race('This request already has an answer.', 'Nothing was changed just now.')],
  ['s-req-booked', 's', 'Clinic: a booked request', () => sRequest({booked:1})],
  ['s-booked-tab', 's', 'Clinic: Booked tab', () => sList({tab:'b'})],
  ['s-past-tab', 's', 'Clinic: Past tab (done and closed)', () => sList({tab:'p'})],
  ['s-empty', 's', 'Clinic: nothing waiting', () => sList({empty:1})],
  ['s-loading', 's', 'Clinic: list loading', () => sList({loading:1})],
  ['s-error', 's', 'Clinic: list could not load', () => sList({error:1})],
  ['s-appt', 's', 'Clinic: the screening appointment (therapist view)', () => sAppt()]];

const bar = document.getElementById('bar'), stage = document.getElementById('stage');
if (!SHOT && bar) bar.innerHTML = `<div class="mock"><b>AAC screening requests, option A (final)</b><label>Screen <select id="pick">${S.map(([id, , t]) => `<option value="${id}">${t}</option>`).join('')}</select></label>
  <span class="note">${S.length} states. Made-up data. Words: ../spec.md</span></div>`;
function render() {
  const id = (location.hash || '#p-start').slice(1);
  const sc = S.find((s) => s[0] === id) || S[0];
  stage.className = 'stage';
  stage.innerHTML = `<div class="frame ${sc[1] === 'p' ? 'phone' : 'laptop'}">${sc[3]()}</div>`;
  /* No names in the tab title (spec §1). */
  document.title = sc[1] === 'p' ? 'AAC screening request | Love Faith Hope (mockup)' : 'AAC screening requests | Staff (mockup)';
  const pk = document.getElementById('pick'); if (pk) pk.value = sc[0];
}
if (bar) bar.addEventListener('change', (e) => { if (e.target.id === 'pick') location.hash = e.target.value; });
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
stage.addEventListener('click', (e) => { const a = e.target.closest('a[href="#0"]'); if (a) e.preventDefault(); });
render();
window.__SCENES = S.map((s) => [s[0], s[1]]);
})();
