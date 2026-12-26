/* Interactive map of how Warranty Vault saves a product. Positions are percentages. */
(site => {
  'use strict';
  const NODES = {
    ui: ['Compose UI', 16, 50, 'You add a product and photograph its bill in a Jetpack Compose screen.'],
    vm: ['ViewModel', 16, 87, 'The ViewModel holds screen state and passes the work on.'],
    svc: ['Services', 50, 87, 'Services hold the rules, including the leap-year safe expiry date.'],
    repo: ['Repositories', 84, 87, 'Repositories hide where data is stored.'],
    db: ['Room', 84, 50, 'Room saves products in a database on the phone.'],
    files: ['App storage', 50, 50, 'Bills are copied into private app storage.'],
    work: ['WorkManager', 50, 13, 'WorkManager runs a check once a day, with no server involved.'],
    note: ['Reminder', 16, 13, 'A notification arrives before the warranty ends.']
  };
  const LINES = ['ui-vm', 'vm-svc', 'svc-repo', 'repo-db', 'svc-files', 'work-note'];
  const ROUTE = ['ui-vm', 'vm-svc', 'svc-files', 'svc-repo', 'repo-db', 'work-note'];
  const wait = ms => new Promise(r => setTimeout(r, ms));

  site.createSystemMap = function ({ box, button, text, reduced }) {
    let trip = 0;   // a new run or a click cancels the one before
    function describe(id) {
      box.querySelectorAll('button').forEach(b => b.classList.toggle('lit', b.dataset.id === id));
      text.textContent = NODES[id][3];
    }
    box.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' + LINES.map(l => {
      const [a, b] = l.split('-').map(k => NODES[k]);
      return `<line x1="${a[1]}" y1="${a[2]}" x2="${b[1]}" y2="${b[2]}"/>`;
    }).join('') + '</svg>';
    for (const [id, [label, x, y]] of Object.entries(NODES)) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.id = id; b.textContent = label; b.style.left = `${x}%`; b.style.top = `${y}%`;
      b.onclick = () => { trip++; button.disabled = false; box.querySelectorAll('.pulse').forEach(p => p.remove()); describe(id); };
      box.append(b);
    }
    describe('ui');

    const at = k => ({ left: `${NODES[k][1]}%`, top: `${NODES[k][2]}%` });
    button.onclick = async () => {
      const id = ++trip;
      button.disabled = true;
      describe('ui'); await wait(1100);
      for (const hop of ROUTE) {
        if (id !== trip) return;
        const [a, b] = hop.split('-');
        if (a === 'work') { describe(a); await wait(1700); if (id !== trip) return; }   // starts on its own, later
        if (!reduced) {
          const dot = document.createElement('div');
          dot.className = 'pulse'; box.querySelector('svg').after(dot);
          await dot.animate([at(a), at(b)], { duration: 600, easing: 'ease-in-out', fill: 'forwards' }).finished.catch(() => {});
          dot.remove();
        }
        if (id !== trip) return;
        describe(b); await wait(1700);
      }
      if (id === trip) button.disabled = false;
    };
  };
})(window.site = window.site || {});
