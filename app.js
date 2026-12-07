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
    const li = el('li');
    const date = el('div', 'date');
    date.append(
      el('div', 'day', String(d.getDate())),
      el('div', 'mon', d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }))
    );
    const info = el('div', 'info');
    const title = el('h2');
    if (e.url) {
      const a = el('a', '', e.title);
      a.href = e.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      title.append(a);
    } else {
      title.textContent = e.title;
    }
    info.append(
      el('span', 'badge', e.category),
      title,
      el('p', '', [e.time, e.location].filter(Boolean).join(' · '))
    );
    if (e.notes) info.append(el('p', '', e.notes));
    li.append(date, info);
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
