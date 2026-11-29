// Общее для главных страниц (город, аэропорт, пиццерия): вход по группе и PIN, сессия, прогресс лаб, открытые лабы.
// Обычный скрипт без сборки: <script src="…/common/home.js"></script> → window.Home.
// Сессия та же, что в лабах (localStorage 'air-session'): вошёл на любой главной — лабы открываются уже «вошедшими».
(function () {
  const $ = id => document.getElementById(id);
  const esc = s =>
    String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
  const json = k => {
    try {
      return JSON.parse(localStorage.getItem(k));
    } catch (e) {
      return null;
    }
  };
  const online = /^https?:$/.test(location.protocol);
  const H = {
    $,
    esc,
    json,
    online,
    sess: json('air-session'),
    seed: json('air-seed'),
  };
  // где лежат сохранения лабы: с сервером — по номеру студента, без сервера — по номеру в журнале
  H.keyOf = f => (H.sess && H.sess.sid ? f.store + 's' + H.sess.sid : H.seed != null ? f.store + H.seed : null);
  H.starsOf = r => (!r || !r.done ? 0 : (r.fails || 0) === 0 ? 3 : r.fails <= 2 ? 2 : 1);
  // f: {store, levels: [ключи уровней]}; P — прогресс с сервера (если есть)
  H.progress = (f, P) => {
    P = P || (H.keyOf(f) && json(H.keyOf(f)));
    const lv = (P && P.lv) || {};
    return {P, done: f.levels.filter(k => (lv[k] || {}).done).length, stars: f.levels.reduce((s, k) => s + H.starsOf(lv[k]), 0), lv};
  };
  // прогресс с сервера: работа могла быть начата на другом компьютере; берём, если там пройдено не меньше
  H.pull = labs => {
    if (!(H.sess && H.sess.token && online)) return Promise.resolve({});
    return Promise.all(
      labs.map(f =>
        fetch(`/api/progress?lab=${f.lab}`, {headers: {'X-Labs-Token': H.sess.token}})
          .then(r => (r.ok ? r.json() : null))
          .then(j => [f, j && j.data ? H.progress(f, j.data) : null])
          .catch(() => [f, null]),
      ),
    ).then(list => {
      const prog = {};
      list.forEach(([f, p]) => {
        if (p && p.done >= H.progress(f).done) prog[f.lab] = p;
      });
      return prog;
    });
  };
  // какие лабы открыты студентам (ЛР-15 и дальше открывает преподаватель); null — сервера нет
  H.labsOpen = () =>
    online
      ? fetch('/api/labs')
          .then(r => (r.ok ? r.json() : null))
          .then(j => (j && j.open) || null)
          .catch(() => null)
      : Promise.resolve(null);
  H.api = async (path, body) => {
    const r = await fetch(path, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.err || 'Сервер не ответил');
    return j;
  };
  H.clientId = () => {
    let c = localStorage.getItem('air-client');
    if (!c) {
      c = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem('air-client', c);
    }
    return c;
  };
  // кто вошёл — в элемент el; «выйти» снимает сессию
  H.showWho = el => {
    if (H.sess && H.sess.fio)
      el.innerHTML = `<b>${esc(H.sess.fio)}</b><span class="mu">${esc(H.sess.grp)} · вариант ${esc(H.sess.seed)}</span> · <a id="logout">выйти</a>`;
    else if (H.seed != null) el.innerHTML = `<b>Вариант № ${esc(H.seed)}</b><span class="mu">номер в журнале на этом компьютере</span>`;
    else el.innerHTML = '';
    if ($('logout'))
      $('logout').onclick = () => {
        localStorage.removeItem('air-session');
        location.reload();
      };
  };
  // стойка регистрации: блок #checkin с полями #lgG, #lgS, #lgP, #lgGo, #lgNote; onLogin(сессия) — после входа
  H.checkin = async onLogin => {
    if ((H.sess && H.sess.token) || !online) return;
    let groups;
    try {
      groups = (await H.api('/api/groups')).groups;
    } catch (e) {
      return; // сервера нет — вход по номеру в журнале в самой лабе
    }
    if (!groups || !groups.length) return;
    $('checkin').hidden = false;
    const lastG = localStorage.getItem('air-grp');
    $('lgG').innerHTML = groups.map(g => `<option ${g === lastG ? 'selected' : ''}>${esc(g)}</option>`).join('');
    $('lgS').value = localStorage.getItem('air-name') || '';
    const note = (t, err) => {
      $('lgNote').textContent = t;
      $('lgNote').className = 'note' + (err ? ' err' : '');
    };
    const hint = () => note('Входите впервые — придумайте PIN из 4 цифр и запомните его.');
    $('lgG').onchange = () => localStorage.setItem('air-grp', $('lgG').value);
    const go = async () => {
      if (!$('lgS').value.trim()) {
        $('lgS').focus();
        return note('Впишите свою фамилию.', true);
      }
      if (!/^\d{4}$/.test($('lgP').value)) {
        $('lgP').focus();
        return note('PIN — ровно 4 цифры.', true);
      }
      try {
        const r = await H.api('/api/login', {grp: $('lgG').value, name: $('lgS').value, pin: $('lgP').value, dev: H.clientId()});
        H.sess = {token: r.token, sid: r.sid, fio: r.fio, grp: r.grp, seed: r.seed};
        localStorage.setItem('air-session', JSON.stringify(H.sess));
        localStorage.setItem('air-grp', r.grp);
        localStorage.setItem('air-name', $('lgS').value.trim());
        $('checkin').hidden = true;
        onLogin(H.sess);
      } catch (e) {
        note(e.message, true);
      }
    };
    $('lgGo').onclick = go;
    $('lgS').onkeydown = $('lgP').onkeydown = e => {
      if (e.key === 'Enter') go();
    };
    hint();
  };
  H.clock = el => {
    const tick = () => {
      el.textContent = new Date().toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'});
    };
    tick();
    setInterval(tick, 10000);
  };
  // лабы: где хранится прогресс и ключи уровней по порядку (для прогресса на главных)
  const lv = (p, n) => Array.from({length: n}, (_, i) => p + (i + 1)); // уровни ещё не готовых лаб — по номерам
  H.LABS = {
    lr13: {
      lab: 'lr13',
      store: 'air3d-lr13-',
      levels: [
        'board',
        'board2',
        'biz',
        'eco',
        'first',
        'family',
        'meal2',
        'nulls',
        'badmeal',
        'bags',
        'heavy',
        'row6',
        'school',
        'group',
        'dupid',
        'newbag',
        'hunt',
        'lookup',
        'final',
      ],
    },
    lr14: {
      lab: 'lr14',
      store: 'air3d-lr14-',
      levels: [
        'kids',
        'rest',
        'byear',
        'window',
        'rename',
        'two',
        'light',
        'scale',
        'atomic',
        'noshow',
        'cascade',
        'setnull',
        'restrict',
        'dest',
        'loyal',
        'gold',
        'soft',
        'back',
        'hunt',
        'final',
      ],
    },
    lr15: {
      lab: 'lr15',
      store: 'air3d-lr15-',
      levels: [
        'star',
        'cols',
        'loyal',
        'grams',
        'eq',
        'noteq',
        'cmp',
        'ge',
        'range',
        'inlist',
        'notin',
        'noyear',
        'like',
        'letter',
        'order2',
        'paren',
        'null',
        'distinct',
        'meals',
        'oldest',
        'top',
        'final',
      ],
    },
    lr16: {
      lab: 'lr16',
      store: 'air3d-lr16-',
      levels: [
        'links',
        'owner',
        'mybags',
        'dest',
        'city',
        'weight',
        'sorted',
        'disc',
        'cardbags',
        'cross',
        'three',
        'dest3',
        'leftall',
        'empty',
        'noflight',
        'nobag',
        'final',
      ],
    },
    // пиццерия: лабы открывает преподаватель
    lr17: {
      lab: 'lr17',
      store: 'pizza-lr17-',
      gated: true,
      levels: [
        'count',
        'sum',
        'avg',
        'nulls',
        'minmax1',
        'qty',
        'uniq',
        'bypizza',
        'sumcour',
        'minmax',
        'byday',
        'bydist',
        'veg',
        'transport',
        'avgdist',
        'having',
        'havsum',
        'busy',
        'hotdays',
        'wherehav',
        'aggwhere',
        'final',
      ],
    },
    lr18: {
      lab: 'lr18',
      store: 'pizza-lr18-',
      gated: true,
      levels: [
        'aboveavg',
        'maxrow',
        'belowavg',
        'minrow',
        'firstday',
        'biggroup',
        'inlist',
        'incond',
        'bytransport',
        'nophone',
        'notexists',
        'notin',
        'unsold',
        'quiet',
        'sub2',
        'join2',
        'exists',
        'corr',
        'final',
      ],
    },
    lr19: {
      lab: 'lr19',
      store: 'pizza-lr19-',
      gated: true,
      levels: [
        'menu',
        'month',
        'big',
        'letter',
        'nophone',
        'named',
        'one',
        'total',
        'per',
        'twice',
        'avgp',
        'over',
        'never',
        'newest',
        'veg',
        'fleet',
        'pickup',
        'cheap',
        'district',
        'percour',
        'months',
        'check',
      ],
    },
    lr20: {
      lab: 'lr20',
      store: 'pizza-lr20-',
      gated: true,
      levels: [
        'ins2',
        'upd1',
        'aim',
        'del',
        'qtyfix',
        'phone',
        'cancel',
        'guarded',
        'forget',
        'txroll',
        'txcommit',
        'oops',
        'swap',
        'parent',
        'abort',
        'raise',
        'sick',
        'repeat',
        'leave',
        'cheapup',
        'late',
        'move',
        'dropmenu',
        'final',
      ],
    },
    // библиотека: лабы открывает преподаватель
    lr21: {
      lab: 'lr21',
      store: 'library-lr21-',
      gated: true,
      levels: [
        'ins3',
        'fkfail',
        'noyear',
        'aim',
        'thick',
        'delnew',
        'delref',
        'delaim',
        'newcard',
        'twocol',
        'reauthor',
        'addcol',
        'addnull',
        'genre',
        'dropcol',
        'fix',
        'ckloan',
        'txdel',
        'return',
        'txerr',
        'final',
      ],
    },
    lr22: {
      lab: 'lr22',
      store: 'library-lr22-',
      gated: true,
      levels: [
        'small',
        'fill',
        'pk',
        'nonkey',
        'range',
        'byauthor',
        'join',
        'report',
        'guess3',
        'limit',
        'sort',
        'group',
        'combo',
        'decade',
        'twoids',
        'most',
        'keyrange',
        'join3',
        'guess3b',
        'final',
        'orcond',
        'estmiss',
        'having',
        'offset',
        'rewrite',
        'joinagg',
        'keyset',
        'notloaned',
        'topthick',
        'readers',
      ],
    },
    lr23: {
      lab: 'lr23',
      store: 'library-lr23-',
      gated: true,
      levels: [
        'before',
        'create',
        'order',
        'likeidx',
        'onlyidx',
        'func',
        'exprix',
        'fk',
        'multi',
        'multiord',
        'list',
        'uniq',
        'uniqfail',
        'pages',
        'bitmapor',
        'wide',
        'after',
        'size',
        'extra',
        'final',
        'maxpages',
        'newest',
        'ordermulti',
        'lowerlike',
        'dupidx',
        'partial',
        'choose',
        'uniqisbn',
        'covering',
        'sizes',
      ],
    },
    lr24: {
      lab: 'lr24',
      store: 'library-lr24-',
      gated: true,
      levels: [
        'role',
        'grant',
        'dp',
        'asrole',
        'who',
        'deny',
        'revoke',
        'check',
        'colgrant',
        'colcheck',
        'updcol',
        'insgrant',
        'group',
        'member',
        'lock',
        'dump',
        'rename',
        'restore',
        'again',
        'final',
        'librarian',
        'libcheck',
        'libcols',
        'viagroup',
        'guest',
        'genre',
        'dump2',
        'kick',
        'dropstaff',
        'audit',
      ],
    },
    lr25: {
      lab: 'lr25',
      store: 'library-lr25-',
      gated: true,
      levels: [
        'first',
        'use',
        'bygroup',
        'live',
        'readers',
        'onloan',
        'overdue',
        'replace',
        'replacefail',
        'stats',
        'dropfail',
        'grantview',
        'asrole',
        'updview',
        'thick',
        'leak',
        'checkopt',
        'noupd',
        'matview',
        'final',
        'returned',
        'bookloans',
        'popular',
        'never',
        'top',
        'recent',
        'roleupd',
        'onloanrole',
        'addcol',
        'mvloans',
      ],
    },
    lr26: {
      lab: 'lr26',
      store: 'library-lr26-',
      gated: true,
      levels: [
        'rownum',
        'total',
        'part',
        'share',
        'wherefail',
        'top3',
        'rank',
        'dense',
        'running',
        'runsum',
        'lag',
        'lead',
        'firstval',
        'ntile',
        'aggwin',
        'pct',
        'named',
        'moving',
        'thicker',
        'final',
        'nth',
        'firstloan',
        'above',
        'bookrank',
        'decade',
        'runloans',
        'again',
        'rankview',
        'prevtitle',
        'month',
      ],
    },
  };
  // «миры» города: какие лабы где
  H.WORLDS = {
    airport: ['lr13', 'lr14', 'lr15', 'lr16'],
    pizza: ['lr17', 'lr18', 'lr19', 'lr20'],
    library: ['lr21', 'lr22', 'lr23', 'lr24', 'lr25', 'lr26'],
  };
  H.live = (lab, open) => !H.LABS[lab].gated || !!(open && open[lab]);
  // карта города показывается, когда открыт хоть один «мир» после аэропорта (или по ссылке /?map)
  H.CITY_LABS = ['lr17', 'lr18', 'lr19', 'lr20', 'lr21', 'lr22', 'lr23', 'lr24', 'lr25', 'lr26'];
  H.cityOpen = open => !!open && H.CITY_LABS.some(l => open[l]);
  window.Home = H;
})();
