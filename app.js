const listEl = document.getElementById('events');
const emptyEl = document.getElementById('empty');
const catEl = document.getElementById('category');
const sortEl = document.getElementById('sort');
const upcomingEl = document.getElementById('upcoming');
let events = [];

const stamp = (e) => new Date(`${e.date}T${e.time || '00:00'}`).getTime();

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function render() {
  const cat = catEl.value;
  const now = Date.now();
  const items = events
    .filter((e) => cat === 'all' || e.category === cat)
    .filter((e) => !upcomingEl.checked || stamp(e) >= now)
    .sort((a, b) => (sortEl.value === 'asc' ? 1 : -1) * (stamp(a) - stamp(b)));

  listEl.replaceChildren();
  emptyEl.hidden = items.length > 0;
  for (const e of items) {
    const d = new Date(`${e.date}T00:00`);
    const link = e.ticketUrl || e.url;
    const li = el('li');
    const card = link ? el('a', 'card') : el('div', 'card');
    if (link) {
      card.href = link;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';
    }
    const date = el('div', 'date');
    date.append(
      el('div', 'day', String(d.getDate())),
      el('div', 'mon', d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }))
    );
    const info = el('div', 'info');
    info.append(
      el('span', 'badge', e.category),
      el('h2', '', e.title),
      el('p', '', [e.time, e.location].filter(Boolean).join(' · '))
    );
    if (e.notes) info.append(el('p', 'notes', e.notes));
    if (link) info.append(el('p', 'cta', e.ticketUrl ? 'Tickets & details →' : 'Event details →'));
    card.append(date, info);
    li.append(card);
    listEl.append(li);
  }
}

fetch('events.json')
  .then((r) => r.json())
  .then((data) => {
    events = data;
    [...new Set(events.map((e) => e.category))].sort().forEach((c) => {
      catEl.append(new Option(c, c));
    });
    render();
  })
  .catch((err) => {
    emptyEl.hidden = false;
    emptyEl.textContent = `Could not load events.json (${err.message}). Serve the folder over HTTP.`;
  });

[catEl, sortEl, upcomingEl].forEach((c) => c.addEventListener('change', render));
