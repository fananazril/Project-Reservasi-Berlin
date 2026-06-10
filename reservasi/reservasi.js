// ============================================================
// BERLIN POOL & BISTRO — reservasi.js
// Perbaikan:
//   - Login kasir via API MySQL (bukan localStorage BerlinDB)
//   - Status meja dari GET /api/tables (bukan localStorage)
//   - Hapus db.js / BerlinDB
// ============================================================

const API_BASE = 'https://berlinbilliard.com/berlin-api';

function esc(s) {
  return (s == null ? '' : String(s))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

function parseWIB(str) {
  if (!str) return new Date();
  // Tambah +07:00 agar browser tidak anggap UTC
  return new Date(str.replace(' ', 'T') + '+07:00');
}

// ── DATA MEJA (master statis, status dari API) ───────────────
const TABLES_L1 = [
  { id: 1,  brand: 'Xinjue', floor: 1, label: 'Meja 1'  },
  { id: 2,  brand: 'Xinjue', floor: 1, label: 'Meja 2'  },
  { id: 3,  brand: 'Xinjue', floor: 1, label: 'Meja 3'  },
  { id: 4,  brand: 'Xinjue', floor: 1, label: 'Meja 4'  },
  { id: 5,  brand: 'Xinjue', floor: 1, label: 'Meja 5'  },
  { id: 6,  brand: 'Xinjue', floor: 1, label: 'Meja 6'  },
  { id: 7,  brand: 'Xinjue', floor: 1, label: 'Meja 7'  },
  { id: 8,  brand: 'Xinjue', floor: 1, label: 'Meja 8'  },
  { id: 9,  brand: 'Xinjue', floor: 1, label: 'Meja 9'  },
  { id: 10, brand: 'Xinjue', floor: 1, label: 'Meja 10' },
];
const TABLES_L2 = [
  { id: 11, brand: 'Predator',    floor: 2, label: 'No. 1'  },
  { id: 12, brand: 'A+ Billiard', floor: 2, label: 'No. 2'  },
  { id: 13, brand: 'A+ Billiard', floor: 2, label: 'No. 3'  },
  { id: 14, brand: 'A+ Billiard', floor: 2, label: 'No. 4'  },
  { id: 15, brand: 'A+ Billiard', floor: 2, label: 'No. 5'  },
  { id: 16, brand: 'A+ Billiard', floor: 2, label: 'No. 6'  },
  { id: 17, brand: 'A+ Billiard', floor: 2, label: 'No. 7'  },
  { id: 18, brand: 'A+ Billiard', floor: 2, label: 'No. 8'  },
  { id: 19, brand: 'A+ Billiard', floor: 2, label: 'No. 9'  },
  { id: 20, brand: 'A+ Billiard', floor: 2, label: 'No. 10' },
  { id: 21, brand: 'A+ Billiard', floor: 2, label: 'No. 11' },
];
const ALL_TABLES = [].concat(TABLES_L1, TABLES_L2);

// ── STATUS MEJA dari API (bukan localStorage) ────────────────
var tableStatus = {};
ALL_TABLES.forEach(function(t) { tableStatus[t.id] = 'available'; });

// ── AVAILABILITY PER SLOT WAKTU ───────────────────────────────
var availableBySlot = null; // Set<tableId> | null
var tableSlotData   = [];   // array lengkap dari API (termasuk slots[])

async function fetchAvailability(datetimeISO, duration) {
  try {
    var url = API_BASE + '/reservations/availability';
    if (datetimeISO) {
      url += '?datetime=' + encodeURIComponent(datetimeISO)
           + '&duration=' + encodeURIComponent(duration || 2);
    }
    var res  = await fetch(url);
    var data = await res.json();
    if (data.success && data.tables) {
      tableSlotData = data.tables;
      if (datetimeISO) {
        availableBySlot = new Set(
          data.tables.filter(function(t) { return t.available; }).map(function(t) { return t.id; })
        );
      } else {
        // Real-time: update tableStatus dari availability
        availableBySlot = null;
        data.tables.forEach(function(t) {
          tableStatus[t.id] = t.maintenance ? 'maintenance' : (t.available ? 'available' : 'occupied');
        });
      }
    }
  } catch (e) {
    console.warn('[Availability] Gagal fetch:', e);
    availableBySlot = null;
  }
  renderPublicGrid(tablesGridL1, TABLES_L1);
  renderPublicGrid(tablesGridL2, TABLES_L2);
  renderTableSelect();
}

// Ambil status meja terkini dari backend
async function fetchTableStatus() {
  try {
    const res  = await fetch(API_BASE + '/tables', { credentials: 'include' });
    const data = await res.json();
    if (data.success && data.tables) {
      data.tables.forEach(function(t) {
        tableStatus[t.id] = backendToFrontend(t.status);
      });
    }
  } catch (e) {
    console.warn('[Tables] Gagal fetch status meja:', e);
  }
}

// ── SESI KASIR (dari API, bukan localStorage) ────────────────
var _session = null;

async function fetchSession() {
  try {
    const res  = await fetch(API_BASE + '/auth/me', { credentials: 'include' });
    const data = await res.json();
    if (data.success) { _session = data.user; }
    else              { _session = null; }
  } catch (e) {
    _session = null;
  }
}

// ── DOM REFS ─────────────────────────────────────────────────
var tablesGridL1   = document.getElementById('tablesGridL1');
var tablesGridL2   = document.getElementById('tablesGridL2');
var cashierGridL1  = document.getElementById('cashierGridL1');
var cashierGridL2  = document.getElementById('cashierGridL2');
var tableSelect    = document.getElementById('tableNumber');
var bookingForm    = document.getElementById('bookingForm');
var loginModal     = document.getElementById('loginModal');
var cashierModal   = document.getElementById('cashierModal');
var accountsModal  = document.getElementById('accountsModal');
var successModal   = document.getElementById('successModal');
var toastEl        = document.getElementById('toast');
var cashierNavArea = document.getElementById('cashierNavArea');

// ── TOAST ─────────────────────────────────────────────────────
var _toastTimer;
function showToast(msg, type) {
  toastEl.textContent = msg;
  toastEl.className = 'toast show ' + (type || '');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(function() { toastEl.classList.remove('show'); }, 3500);
}

// ── STATUS LABEL ─────────────────────────────────────────────
function statusLabel(s) {
  return s === 'available'   ? 'Tersedia'
       : s === 'pending'     ? 'Menunggu Konfirmasi'
       : s === 'booked'      ? 'Terisi'
       : s === 'maintenance' ? 'Maintenance'
       : 'Terisi';
}

// Status frontend → status backend
function frontendToBackend(s) {
  return s === 'booked' ? 'occupied' : s;
}

// Status backend → status frontend
function backendToFrontend(s) {
  return s === 'occupied' ? 'booked' : s;
}

// ── RENDER PUBLIK ─────────────────────────────────────────────
function renderPublicGrid(container, tables) {
  if (!container) return;
  container.innerHTML = '';
  tables.forEach(function(t) {
    var globalStatus = tableStatus[t.id] || 'available';

    // Cari data slot untuk meja ini
    var slotData = null;
    for (var i = 0; i < tableSlotData.length; i++) {
      if (tableSlotData[i].id === t.id) { slotData = tableSlotData[i]; break; }
    }

    // Tentukan status tampilan
    var status;
    if (availableBySlot !== null) {
      if (globalStatus === 'maintenance') {
        status = 'maintenance';
      } else {
        status = availableBySlot.has(t.id) ? 'available' : 'booked';
      }
    } else {
      status = globalStatus;
    }

    var isAvailable = (status === 'available');

    // ── Buat slot info string ────────────────────────────────
    var slotInfoHtml = '';
    if (slotData && slotData.slots && slotData.slots.length > 0) {
      var parts = slotData.slots.map(function(s) { return s.label; });
      var slotStr = parts.join(', ');
      var slotColor = isAvailable ? 'var(--white-mute)' : '#e74c3c';
      // Jika ada slot tapi meja available sekarang → tampil info booking mendatang
      var prefix = isAvailable ? '🟡 Booking: ' : '🔴 Terisi: ';
      slotInfoHtml = '<div style="font-size:10px;color:' + slotColor + ';margin-top:4px;line-height:1.4">'
                   + prefix + slotStr + '</div>';
      // Tambah info jam bebas berikutnya jika meja terisi
      if (!isAvailable && slotData.nextFree) {
        slotInfoHtml += '<div style="font-size:10px;color:#2ecc71;margin-top:2px">🟢 Bebas mulai: ' + slotData.nextFree + '</div>';
      }
    } else if (availableBySlot !== null && !isAvailable) {
      // Filter slot aktif: bentrok di jam yang dipilih tapi tidak ada slotData
      slotInfoHtml = '<div style="font-size:10px;color:#e74c3c;margin-top:4px">Tidak tersedia di jam ini</div>';
    }
    var card        = document.createElement('div');
    card.className  = 'table-card ' + status;
    card.setAttribute('role', 'listitem');
    if (isAvailable) {
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-label', t.label + ' ' + t.brand + ' Lantai ' + t.floor + ' — Tersedia, klik untuk pilih');
    } else {
      card.setAttribute('aria-label', t.label + ' ' + t.brand + ' — ' + statusLabel(status));
    }
    card.innerHTML =
      '<div class="table-type">'   + t.brand  + '</div>' +
      '<div class="table-num">'    + t.label  + '</div>' +
      '<div class="table-floor">Lantai ' + t.floor + '</div>' +
      '<div class="table-status">' + statusLabel(status) + '</div>' +
      slotInfoHtml;
    if (isAvailable) {
      var handler = (function(tableId) {
        return function() {
          tableSelect.value = tableId;
          document.getElementById('bookingSection').scrollIntoView({ behavior: 'smooth' });
          tableSelect.style.borderColor = 'var(--gold)';
          setTimeout(function() { tableSelect.style.borderColor = ''; }, 1200);
        };
      })(t.id);
      card.addEventListener('click', handler);
      card.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handler(); }
      });
    }
    container.appendChild(card);
  });
}

// ── RENDER SELECT ─────────────────────────────────────────────
function renderTableSelect() {
  if (!tableSelect) return;
  var prev = tableSelect.value;
  tableSelect.innerHTML = '<option value="">Pilih meja...</option>';
  var groups = [
    { label: 'Lantai 1 — Xinjue Table',           tables: TABLES_L1 },
    { label: 'Lantai 2 — Predator & A+ Billiard', tables: TABLES_L2 },
  ];
  groups.forEach(function(g) {
    var grp = document.createElement('optgroup');
    grp.label = g.label;
    var any = false;
    g.tables.forEach(function(t) {
      var globalStatus = tableStatus[t.id] || 'available';
      var isAvail;
      if (availableBySlot !== null) {
        isAvail = availableBySlot.has(t.id) && globalStatus !== 'maintenance';
      } else {
        isAvail = globalStatus === 'available';
      }
      if (isAvail) {
        var opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = t.label + ' — ' + t.brand + ' (Lantai ' + t.floor + ')';
        grp.appendChild(opt);
        any = true;
      }
    });
    if (any) tableSelect.appendChild(grp);
  });
  if (prev) tableSelect.value = prev;
}

// ── RENDER KASIR GRID (toggle lokal, simpan via API) ─────────
// Simpan perubahan sementara sebelum klik Simpan
var _pendingStatus = {};

function renderCashierGrid(container, tables) {
  if (!container) return;
  container.innerHTML = '';
  tables.forEach(function(t) {
    var status = _pendingStatus[t.id] !== undefined
               ? _pendingStatus[t.id]
               : (tableStatus[t.id] || 'available');
    var card = document.createElement('div');
    card.className = 'cashier-table ' + status;
    card.setAttribute('role', 'listitem');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', t.label + ' — ' + statusLabel(status) + ', klik untuk ubah');
    card.innerHTML =
      '<div class="c-num">'    + t.label + '</div>' +
      '<div class="c-brand">'  + t.brand + '</div>' +
      '<div class="c-status">' + statusLabel(status) + '</div>';

    var toggle = (function(tableId) {
      return function() {
        var cur  = _pendingStatus[tableId] !== undefined
                 ? _pendingStatus[tableId]
                 : (tableStatus[tableId] || 'available');
        var next = cur === 'available'  ? 'booked'
                 : cur === 'booked'     ? 'maintenance'
                 : 'available';
        _pendingStatus[tableId] = next;
        renderCashierGrid(container, tables);
      };
    })(t.id);

    card.addEventListener('click', toggle);
    card.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });
    container.appendChild(card);
  });
}

function renderAll() {
  renderPublicGrid(tablesGridL1, TABLES_L1);
  renderPublicGrid(tablesGridL2, TABLES_L2);
  renderCashierGrid(cashierGridL1, TABLES_L1);
  renderCashierGrid(cashierGridL2, TABLES_L2);
  renderTableSelect();
}

// ── NAVBAR AUTH STATE ─────────────────────────────────────────
function updateNavbarAuthState() {
  if (_session) {
    cashierNavArea.innerHTML =
      '<div class="cashier-logged-in">' +
        '<div class="cashier-user-badge">' +
          '<span>' + _session.name + '</span>' +
          '<span class="role-badge">' + _session.role + '</span>' +
        '</div>' +
        '<button class="btn-cashier-open" id="openCashierBtn" aria-label="Buka panel kasir">Buka Panel</button>' +
      '</div>';
    document.getElementById('openCashierBtn').addEventListener('click', openCashierPanel);
  } else {
    cashierNavArea.innerHTML =
  '<div class="btn-cashier-wrapper">' +
    '<button class="btn-cashier" id="openLoginBtn" aria-label="Login ke panel kasir">' +
      '<svg viewBox="0 0 24 24" fill="none" width="14" height="14" aria-hidden="true">' +
        '<path d="M20 7H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM1 10h22M8 21h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '</svg>' +
      'Kasir Panel' +
    '</button>' +
    '<span class="navbar-pending-dot" id="navbarPendingDot"></span>' +
  '</div>';
document.getElementById('openLoginBtn').addEventListener('click', openLoginModal);
  }
}

// ── LOGIN via API ─────────────────────────────────────────────
function openLoginModal() {
  var errEl = document.getElementById('loginError');
  errEl.textContent = '';
  errEl.classList.remove('show');
  document.getElementById('loginUsername').value = '';
  document.getElementById('loginPassword').value = '';
  loginModal.classList.add('open');
  setTimeout(function() { document.getElementById('loginUsername').focus(); }, 150);
}

document.getElementById('closeLoginBtn').addEventListener('click', function() {
  loginModal.classList.remove('open');
  // Bersihkan countdown jika modal ditutup paksa
  clearInterval(_lockoutTimer);
  var btn = document.getElementById('loginSubmitBtn');
  var pwEl = document.getElementById('loginPassword');
  var unEl = document.getElementById('loginUsername');
  btn.disabled  = false;
  btn.textContent = 'Masuk';
  pwEl.disabled = false;
  unEl.disabled = false;
});
loginModal.addEventListener('click', function(e) {
  if (e.target !== loginModal) return;
  loginModal.classList.remove('open');
  clearInterval(_lockoutTimer);
  var btn = document.getElementById('loginSubmitBtn');
  var pwEl = document.getElementById('loginPassword');
  var unEl = document.getElementById('loginUsername');
  btn.disabled  = false;
  btn.textContent = 'Masuk';
  pwEl.disabled = false;
  unEl.disabled = false;
});
document.getElementById('pwToggle').addEventListener('click', function() {
  var pw = document.getElementById('loginPassword');
  pw.type = pw.type === 'password' ? 'text' : 'password';
  this.setAttribute('aria-label', pw.type === 'password' ? 'Tampilkan password' : 'Sembunyikan password');
});
document.getElementById('loginPassword').addEventListener('keydown', function(e) {
  if (e.key === 'Enter') doLogin();
});
document.getElementById('loginUsername').addEventListener('keydown', function(e) {
  if (e.key === 'Enter') document.getElementById('loginPassword').focus();
});
document.getElementById('loginSubmitBtn').addEventListener('click', doLogin);

// Countdown timer untuk lockout UI
var _lockoutTimer = null;

function startLockoutCountdown(secsLeft) {
  var btn   = document.getElementById('loginSubmitBtn');
  var errEl = document.getElementById('loginError');
  var pwEl  = document.getElementById('loginPassword');
  var unEl  = document.getElementById('loginUsername');

  // Disable semua input selama lockout
  btn.disabled  = true;
  pwEl.disabled = true;
  unEl.disabled = true;

  clearInterval(_lockoutTimer);

  function tick() {
    if (secsLeft <= 0) {
      clearInterval(_lockoutTimer);
      btn.disabled  = false;
      pwEl.disabled = false;
      unEl.disabled = false;
      btn.textContent = 'Masuk';
      errEl.textContent = 'Silakan coba lagi.';
      pwEl.value = '';
      unEl.focus();
      return;
    }
    var m = Math.floor(secsLeft / 60);
    var s = secsLeft % 60;
    var timeStr = m > 0
      ? m + ' menit ' + String(s).padStart(2, '0') + ' detik'
      : s + ' detik';
    btn.textContent   = 'Tunggu ' + timeStr;
    errEl.textContent = 'Akses dikunci. Coba lagi dalam ' + timeStr + '.';
    errEl.classList.add('show');
    secsLeft--;
  }

  tick();
  _lockoutTimer = setInterval(tick, 1000);
}

async function doLogin() {
  var username = document.getElementById('loginUsername').value.trim();
  var password = document.getElementById('loginPassword').value;
  var errEl    = document.getElementById('loginError');
  var btn      = document.getElementById('loginSubmitBtn');

  if (!username || !password) {
    errEl.textContent = 'Username dan password tidak boleh kosong.';
    errEl.classList.add('show'); return;
  }

  btn.disabled = true;
  btn.textContent = 'Memproses...';

  try {
    const res  = await fetch(API_BASE + '/auth/login', {
      method:      'POST',
      headers:     { 'Content-Type': 'application/json' },
      credentials: 'include',
      body:        JSON.stringify({ username, password }),
    });
    const data = await res.json();

    if (data.success) {
      clearInterval(_lockoutTimer);
      _session = data.user;
      loginModal.classList.remove('open');
      updateNavbarAuthState();
      showToast(data.message, 'success');
      setTimeout(openCashierPanel, 400);
    } else if (data.locked && data.secsLeft > 0) {
      // IP dikunci — mulai countdown
      startLockoutCountdown(data.secsLeft);
      return; // jangan re-enable tombol, countdown yang handle
    } else {
      errEl.textContent = data.message || 'Login gagal.';
      errEl.classList.add('show');
      document.getElementById('loginPassword').value = '';
      document.getElementById('loginPassword').focus();
      btn.disabled = false;
      btn.textContent = 'Masuk';
    }
  } catch (e) {
    errEl.textContent = 'Tidak dapat terhubung ke server. Coba lagi.';
    errEl.classList.add('show');
    btn.disabled = false;
    btn.textContent = 'Masuk';
  }
}

// ── CASHIER PANEL ─────────────────────────────────────────────
function openCashierPanel() {
  if (!_session) { openLoginModal(); return; }
  document.getElementById('cashierWelcome').textContent = _session.name + ' · ' + _session.role;
  var accBtn = document.getElementById('openAccountsBtn');
  accBtn.style.display = _session.role === 'admin' ? 'inline-flex' : 'none';
  _pendingStatus = {}; // reset pending changes saat buka panel
  renderCashierGrid(cashierGridL1, TABLES_L1);
  renderCashierGrid(cashierGridL2, TABLES_L2);
  cashierModal.classList.add('open');
}

document.getElementById('closeCashierBtn').addEventListener('click', function() {
  cashierModal.classList.remove('open');
});
cashierModal.addEventListener('click', function(e) {
  if (e.target === cashierModal) cashierModal.classList.remove('open');
});

// Reset semua via API
document.getElementById('resetAllBtn').addEventListener('click', async function() {
  if (!confirm('Reset semua meja ke status Tersedia?')) return;
  var btn = this;
  btn.disabled = true;
  btn.textContent = 'Mereset...';
  try {
    // Reset SEMUA meja — tidak pakai filter lokal supaya tidak ada yang terlewat
    await Promise.all(ALL_TABLES.map(function(t) {
      return fetch(API_BASE + '/tables/' + t.id, {
        method:      'PATCH',
        headers:     { 'Content-Type': 'application/json' },
        credentials: 'include',
        body:        JSON.stringify({ status: 'available' }),
      });
    }));
    // Ambil ulang dari DB — jangan percaya cache lokal
    await fetchTableStatus();
    _pendingStatus = {};
    renderAll();
    showToast('Semua meja direset ke Tersedia', 'success');
  } catch (e) {
    showToast('Gagal reset meja. Coba lagi.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Reset Semua';
  }
});

// Simpan status via API
document.getElementById('saveCashierBtn').addEventListener('click', async function() {
  var btn = this;
  var changed = Object.keys(_pendingStatus);
  if (changed.length === 0) {
    cashierModal.classList.remove('open');
    showToast('Tidak ada perubahan.', '');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Menyimpan...';

  try {
    var results = await Promise.allSettled(changed.map(function(id) {
      var backendStatus = frontendToBackend(_pendingStatus[id]);
      return fetch(API_BASE + '/tables/' + id, {
        method:      'PATCH',
        headers:     { 'Content-Type': 'application/json' },
        credentials: 'include',
        body:        JSON.stringify({ status: backendStatus }),
      }).then(function(r) { return r.json(); });
    }));

    var allOk = results.every(function(r) { return r.status === 'fulfilled' && r.value.success; });

    if (allOk) {
      // Ambil ulang dari DB untuk pastikan sinkron
      await fetchTableStatus();
      _pendingStatus = {};
      renderAll();
      cashierModal.classList.remove('open');
      showToast('Status meja berhasil disimpan', 'success');
    } else {
      showToast('Sebagian meja gagal disimpan. Coba lagi.', 'error');
    }
  } catch (e) {
    showToast('Gagal menyimpan status meja.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Simpan Status';
  }
});

// Logout via API
document.getElementById('logoutCashierBtn').addEventListener('click', async function() {
  if (!confirm('Logout dari panel kasir?')) return;
  try {
    await fetch(API_BASE + '/auth/logout', { method: 'POST', credentials: 'include' });
  } catch (e) { /* tetap logout di sisi frontend */ }
  _session = null;
  cashierModal.classList.remove('open');
  updateNavbarAuthState();
  showToast('Anda telah logout.', '');
});

// ── ACCOUNT MANAGEMENT via API ───────────────────────────────
document.getElementById('openAccountsBtn').addEventListener('click', function() {
  // Sembunyikan opsi admin dari dropdown — admin hanya bisa buat akun kasir
  var roleSelect = document.getElementById('newRole');
  if (roleSelect) {
    Array.from(roleSelect.options).forEach(function(opt) {
      if (opt.value === 'admin') opt.style.display = 'none';
    });
    roleSelect.value = 'kasir';
  }
  renderAccountsList();
  accountsModal.classList.add('open');
});
document.getElementById('closeAccountsBtn').addEventListener('click', function() {
  accountsModal.classList.remove('open');
});
accountsModal.addEventListener('click', function(e) {
  if (e.target === accountsModal) accountsModal.classList.remove('open');
});

async function renderAccountsList() {
  var container = document.getElementById('accountsList');
  container.innerHTML = '<p style="color:var(--white-mute);font-size:12px;padding:16px 0">Memuat data akun...</p>';

  try {
    const res  = await fetch(API_BASE + '/users', { credentials: 'include' });
    const data = await res.json();

    if (!data.success) {
      container.innerHTML = '<p style="color:var(--error,#e74c3c);font-size:12px;padding:16px 0">' + (data.message || 'Gagal memuat akun.') + '</p>';
      return;
    }

    var accounts = (data.users || []).filter(function(a) { return a.is_active === 1; });
    container.innerHTML = '';

    if (!accounts.length) {
      container.innerHTML = '<p style="color:var(--white-mute);font-size:12px;padding:16px 0">Belum ada akun kasir.</p>';
      return;
    }

    accounts.forEach(function(acc) {
      var isSelf = _session && _session.id === acc.id;
      var row = document.createElement('div');
      row.className = 'account-row';
      row.innerHTML =
        '<div class="account-info">' +
          '<div class="account-avatar" aria-hidden="true">' + esc(acc.name.charAt(0).toUpperCase()) + '</div>' +
          '<div>' +
            '<div class="account-name">' + esc(acc.name) + (isSelf ? ' <span style="font-size:9px;color:var(--gold)">(Anda)</span>' : '') + '</div>' +
            '<div class="account-username">@' + esc(acc.username) + '</div>' +
          '</div>' +
          '<span class="account-role-badge ' + esc(acc.role) + '">' + esc(acc.role) + '</span>' +
        '</div>' +
        '<div class="account-actions">' +
          (!isSelf
            ? '<button class="btn-del-account" data-id="' + acc.id + '" aria-label="Hapus akun ' + esc(acc.name) + '">Hapus</button>'
            : '<span style="font-size:10px;color:var(--white-mute)" aria-label="Akun aktif saat ini">—</span>') +
        '</div>';
      container.appendChild(row);
    });

    container.querySelectorAll('.btn-del-account').forEach(function(btn) {
      btn.addEventListener('click', async function() {
        var id  = parseInt(btn.dataset.id);
        var acc = accounts.find(function(a) { return a.id === id; });
        if (!confirm('Hapus akun "' + esc(acc.name) + '"?')) return;
        try {
          const res  = await fetch(API_BASE + '/users/' + id, { method: 'DELETE', credentials: 'include' });
          const data = await res.json();
          showToast(data.message, data.success ? 'success' : 'error');
          if (data.success) renderAccountsList();
        } catch (e) {
          showToast('Gagal menghapus akun.', 'error');
        }
      });
    });

  } catch (e) {
    container.innerHTML = '<p style="color:var(--error,#e74c3c);font-size:12px;padding:16px 0">Tidak dapat terhubung ke server.</p>';
  }
}

document.getElementById('addAccountBtn').addEventListener('click', async function() {
  var username = document.getElementById('newUsername').value.trim();
  var password = document.getElementById('newPassword').value.trim();
  var name     = document.getElementById('newName').value.trim();
  var role     = document.getElementById('newRole').value;
  var btn      = this;

  if (!username || !password || !name) { showToast('Lengkapi semua field akun baru', 'error'); return; }
  if (password.length < 6) { showToast('Password minimal 6 karakter', 'error'); return; }
  if (role !== 'kasir' && role !== 'admin') { showToast('Role tidak valid', 'error'); return; }

  btn.disabled = true;
  btn.textContent = 'Menyimpan...';

  try {
    const res  = await fetch(API_BASE + '/users', {
      method:      'POST',
      headers:     { 'Content-Type': 'application/json' },
      credentials: 'include',
      body:        JSON.stringify({ username, password, name, role }),
    });
    const data = await res.json();
    showToast(data.message, data.success ? 'success' : 'error');
    if (data.success) {
      document.getElementById('newUsername').value = '';
      document.getElementById('newPassword').value = '';
      document.getElementById('newName').value     = '';
      document.getElementById('newRole').value     = 'kasir';
      renderAccountsList();
    }
  } catch (e) {
    showToast('Gagal menambah akun. Coba lagi.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Tambah Akun';
  }
});

// ── BOOKING FORM ──────────────────────────────────────────────
// Jam operasional: 12:00 – 23:00 WIB
var OPEN_HOUR  = 12;
var CLOSE_HOUR = 23;

function isValidBookingHour(date) {
  var h = date.getHours();
  return h >= OPEN_HOUR && h < CLOSE_HOUR;
}

function setDefaultTime() {
  var dt   = new Date(Date.now() + 30 * 60000);
  var pad  = function(n) { return String(n).padStart(2, '0'); };

  // Jika waktu default di luar jam operasional, geser ke 12:00 hari berikutnya/hari ini
  if (dt.getHours() >= CLOSE_HOUR) {
    dt.setDate(dt.getDate() + 1);
    dt.setHours(OPEN_HOUR, 0, 0, 0);
  } else if (dt.getHours() < OPEN_HOUR) {
    dt.setHours(OPEN_HOUR, 0, 0, 0);
  }

  document.getElementById('bookingTime').value =
    dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()) +
    'T' + pad(dt.getHours()) + ':' + pad(dt.getMinutes());

  // Min: 30 menit dari sekarang, Max: tidak melebihi jam 23:00
  var minDt = new Date(Date.now() + 5 * 60000);
  document.getElementById('bookingTime').min =
    minDt.getFullYear() + '-' + pad(minDt.getMonth() + 1) + '-' + pad(minDt.getDate()) +
    'T' + pad(minDt.getHours()) + ':' + pad(minDt.getMinutes());
}
setDefaultTime();

function formatLocalISO(dt) {
  var pad = function(n) { return String(n).padStart(2, '0'); };
  return dt.getFullYear() + '-' + pad(dt.getMonth()+1) + '-' + pad(dt.getDate()) +
         'T' + pad(dt.getHours()) + ':' + pad(dt.getMinutes()) + ':00';
}

document.getElementById('notes').addEventListener('input', function() {
  var len     = this.value.length;
  var counter = document.getElementById('notesCount');
  var wrap    = counter.parentElement;
  counter.textContent = len;
  wrap.className = len >= 250 ? 'char-counter at-limit'
                 : len >= 200 ? 'char-counter near-limit'
                 : 'char-counter';
});

// ── AVAILABILITY: trigger saat datetime atau durasi berubah ───
var _availTimer = null;

function onSlotChange() {
  var timeVal  = document.getElementById('bookingTime').value;
  var duration = document.getElementById('duration').value;

  // Reset filter jika salah satu belum diisi
  if (!timeVal || !duration) {
    availableBySlot = null;
    renderPublicGrid(tablesGridL1, TABLES_L1);
    renderPublicGrid(tablesGridL2, TABLES_L2);
    renderTableSelect();
    return;
  }

  var dt = new Date(timeVal);
  if (isNaN(dt.getTime())) return;

  // Debounce 400ms agar tidak spam request saat user ketik
  clearTimeout(_availTimer);
  _availTimer = setTimeout(function() {
    fetchAvailability(formatLocalISO(dt), parseFloat(duration));
  }, 400);
}

document.getElementById('bookingTime').addEventListener('change', onSlotChange);
document.getElementById('duration').addEventListener('change', onSlotChange);

var _lastWaURL = '';

function openWA(url) {
  _lastWaURL = url;
  var win = window.open(url, '_blank');
  if (!win || win.closed || typeof win.closed === 'undefined') {
    document.getElementById('bookingWaNote').style.display = 'block';
  } else {
    document.getElementById('bookingWaNote').style.display = 'none';
  }
}

document.getElementById('retryWaBtn').addEventListener('click', function() {
  if (_lastWaURL) window.open(_lastWaURL, '_blank');
});

bookingForm.addEventListener('submit', async function(e) {
  e.preventDefault();

  var name     = document.getElementById('guestName').value.trim();
  var tableId  = parseInt(document.getElementById('tableNumber').value);
  var timeRaw  = document.getElementById('bookingTime').value;
  var wa       = document.getElementById('waNumber').value.trim();
  var duration = document.getElementById('duration').value;
  var notes    = document.getElementById('notes').value.trim();

  if (!name)    { showToast('Nama pemesan tidak boleh kosong', 'error'); document.getElementById('guestName').focus(); return; }
  if (name.length > 100) { showToast('Nama terlalu panjang (maks. 100 karakter)', 'error'); return; }
  if (!tableId) { showToast('Pilih nomor meja terlebih dahulu', 'error'); document.getElementById('tableNumber').focus(); return; }
  if (!timeRaw) { showToast('Waktu booking tidak boleh kosong', 'error'); document.getElementById('bookingTime').focus(); return; }

  var bookingDt = new Date(timeRaw);
  var nowPlus30 = new Date(Date.now() + 29 * 60000);
  if (isNaN(bookingDt.getTime())) { showToast('Format waktu tidak valid', 'error'); return; }
  if (bookingDt < nowPlus30)      { showToast('Waktu booking minimal 30 menit dari sekarang', 'error'); document.getElementById('bookingTime').focus(); return; }

  if (!isValidBookingHour(bookingDt)) {
    showToast('Booking hanya tersedia jam 12:00 – 23:00 WIB', 'error');
    document.getElementById('bookingTime').focus(); return;
  }

  if (!wa) { showToast('Nomor WhatsApp tidak boleh kosong', 'error'); document.getElementById('waNumber').focus(); return; }

  var cleanWA = wa.replace(/[\s\-]/g, '');
  cleanWA = cleanWA.replace(/^0/, '');
  cleanWA = cleanWA.replace(/^62/, '');
  cleanWA = cleanWA.replace(/\D/g, '');

  if (cleanWA.length < 9 || cleanWA.length > 13) {
    showToast('Nomor WhatsApp tidak valid (contoh: 812-3456-7890)', 'error');
    document.getElementById('waNumber').focus(); return;
  }
  if (!cleanWA.startsWith('8')) {
    showToast('Nomor WA Indonesia dimulai dengan angka 8', 'error');
    document.getElementById('waNumber').focus(); return;
  }

  if (!duration) { showToast('Pilih estimasi waktu (durasi) bermain', 'error'); document.getElementById('duration').focus(); return; }
  if (notes.length > 250) { showToast('Catatan terlalu panjang (maks. 250 karakter)', 'error'); return; }

  // Ambil info meja untuk template WA di success modal
  var tableInfo = ALL_TABLES.find(function(t) { return t.id === tableId; });

  var submitBtn = document.getElementById('submitBtn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Mengirim...';

  try {
    const response = await fetch(API_BASE + '/reservations', {
      method:      'POST',
      headers:     { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        guestName:     name,
        waNumber:      '62' + cleanWA,
        tableId:       tableId,
        startTime: formatLocalISO(bookingDt),
        durationHours: parseFloat(duration),
        notes:         notes || null,
      }),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || 'Booking gagal');
    }

    // Refresh status meja dari server setelah booking berhasil
    await fetchTableStatus();
    renderAll();

    var bookingRef = result.bookingRef || '';

    // Siapkan info meja untuk template WA
    var mezaLabel = tableInfo
      ? tableInfo.label + ', Lantai ' + tableInfo.floor + ' (' + tableInfo.brand + ')'
      : 'Meja #' + tableId;

    // Template pesan WA untuk pelanggan kirim ke admin
    var waTemplate =
      'Hai Admin, aku *' + name + '* sudah booking ' +
      '*' + mezaLabel + '*, ' +
      'dengan kode referensi *' + bookingRef + '*. ' +
      'Mohon konfirmasi!';

    var waURL = 'https://wa.me/6287869407756?text=' + encodeURIComponent(waTemplate);

    // Tampilkan kode referensi
    var refBox  = document.getElementById('bookingRefBox');
    var refCode = document.getElementById('bookingRefCode');
    if (refBox)  refBox.style.display = 'block';
    if (refCode) refCode.textContent  = bookingRef;

    // Tampilkan seksi instruksi WA
    var waSection = document.getElementById('waConfirmSection');
    if (waSection) waSection.style.display = 'block';

    // Tombol kirim WA
    var sendWaBtn = document.getElementById('sendWaBtn');
    if (sendWaBtn) {
      sendWaBtn.onclick = function() { openWA(waURL); };
    }

    var waNote = document.getElementById('bookingWaNote');
    if (waNote) waNote.style.display = 'none';
    successModal.classList.add('open');

    //setTimeout(function() { openWA(waURL); }, 800);

    bookingForm.reset();
    setDefaultTime();
    availableBySlot = null; // reset filter slot setelah booking berhasil
    document.getElementById('notesCount').textContent = '0';
    document.getElementById('notesCount').parentElement.className = 'char-counter';

  } catch (err) {
    console.error('[Booking]', err);
    showToast(err.message || 'Gagal mengirim reservasi. Coba lagi.', 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Booking Sekarang';
  }
});

// ── SUCCESS MODAL ─────────────────────────────────────────────
document.getElementById('closeSuccessBtn').addEventListener('click', function() {
  successModal.classList.remove('open');
  document.getElementById('bookingWaNote').style.display = 'none';
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ── CLEAR FORM ────────────────────────────────────────────────
document.getElementById('clearFormBtn').addEventListener('click', function() {
  bookingForm.reset();
  setDefaultTime();
  availableBySlot = null; // reset filter slot
  document.getElementById('notesCount').textContent = '0';
  document.getElementById('notesCount').parentElement.className = 'char-counter';
  showToast('Form berhasil direset', '');
});

// ── CASHIER PANEL TABS ────────────────────────────────────────
function initCashierTabs() {
  var tabMeja      = document.getElementById('tabMeja');
  var tabReservasi = document.getElementById('tabReservasi');
  var tabHistory   = document.getElementById('tabHistory');
  var panelMeja    = document.getElementById('panelMeja');
  var panelRes     = document.getElementById('panelReservasi');
  var panelHistory = document.getElementById('panelHistory');
  if (!tabMeja || !tabReservasi) return;

  function setTab(active) {
    // Reset semua tab
    [tabMeja, tabReservasi, tabHistory].forEach(function(t) {
      if (!t) return;
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    [panelMeja, panelRes, panelHistory].forEach(function(p) {
      if (p) p.style.display = 'none';
    });
    // Aktifkan tab yang dipilih
    active.tab.classList.add('active');
    active.tab.setAttribute('aria-selected', 'true');
    if (active.panel) active.panel.style.display = '';
    if (active.onOpen) active.onOpen();
  }

  tabMeja.addEventListener('click', function() {
    setTab({ tab: tabMeja, panel: panelMeja });
  });

  tabReservasi.addEventListener('click', function() {
    setTab({ tab: tabReservasi, panel: panelRes, onOpen: loadPendingReservations });
  });

  if (tabHistory) {
    tabHistory.addEventListener('click', function() {
      setTab({ tab: tabHistory, panel: panelHistory, onOpen: loadHistory });
    });
  }

  // Refresh buttons
  var refreshBtn = document.getElementById('refreshReservasiBtn');
  if (refreshBtn) refreshBtn.addEventListener('click', loadPendingReservations);

  var refreshHistBtn = document.getElementById('refreshHistoryBtn');
  if (refreshHistBtn) refreshHistBtn.addEventListener('click', loadHistory);

  // Logout di tab reservasi
  var logoutBtn2 = document.getElementById('logoutCashierBtn2');
  if (logoutBtn2) logoutBtn2.addEventListener('click', async function() {
    if (!confirm('Logout dari panel kasir?')) return;
    try { await fetch(API_BASE + '/auth/logout', { method: 'POST', credentials: 'include' }); } catch (e) {}
    _session = null;
    cashierModal.classList.remove('open');
    updateNavbarAuthState();
    showToast('Anda telah logout.', '');
  });

  // Logout di tab history
  var logoutBtn3 = document.getElementById('logoutCashierBtn3');
  if (logoutBtn3) logoutBtn3.addEventListener('click', async function() {
    if (!confirm('Logout dari panel kasir?')) return;
    try { await fetch(API_BASE + '/auth/logout', { method: 'POST', credentials: 'include' }); } catch (e) {}
    _session = null;
    cashierModal.classList.remove('open');
    updateNavbarAuthState();
    showToast('Anda telah logout.', '');
  });
}

// ── LOAD HISTORY HARI INI ─────────────────────────────────────
async function loadHistory() {
  var container = document.getElementById('historyList');
  if (!container) return;

  container.innerHTML = '<p style="color:var(--white-mute);font-size:13px;padding:20px 0;text-align:center">Memuat history...</p>';

  try {
    var res  = await fetch(API_BASE + '/reservations/history', { credentials: 'include' });
    var data = await res.json();

    if (!data.success) throw new Error(data.message);

    var list = data.history || [];
    if (list.length === 0) {
      container.innerHTML = '<p style="color:var(--white-mute);font-size:13px;padding:20px 0;text-align:center">Belum ada history hari ini.</p>';
      return;
    }

    container.innerHTML = '';

    list.forEach(function(r) {
      var dt  = parseWIB(r.start_time);
      var pad      = function(n) { return String(n).padStart(2, '0'); };
      var jamStr = pad(dt.getHours()) + ':' + pad(dt.getMinutes());
      var durasiStr = r.duration_hours
        ? (r.duration_hours >= 5 ? 'Loss Table' : r.duration_hours + ' jam')
        : 'Open end';

      // Label & warna status
      var statusMap = {
        confirmed: { label: 'Diterima',  color: '#2ecc71' },
        done:      { label: 'Selesai',   color: '#3498db' },
        cancelled: { label: 'Ditolak',   color: '#e74c3c' },
        expired:   { label: 'Kadaluarsa',color: '#e67e22' },
      };
      var st = statusMap[r.status] || { label: r.status, color: '#aaa' };

      var card = document.createElement('div');
      card.className = 'res-card';
      card.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border:1px solid var(--dark-4);margin-bottom:8px;';
      card.innerHTML =
        '<div style="flex:1;min-width:0">' +
          '<div style="font-size:13px;font-weight:600;color:var(--white);margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(r.guest_name) + '</div>' +
          '<div style="font-size:11.5px;color:var(--white-mute)">' +
            esc(r.table_label) + ' · Lantai ' + esc(String(r.floor)) + ' &nbsp;|&nbsp; ' +
            'Jam ' + jamStr + ' · ' + durasiStr +
          '</div>' +
        '</div>' +
        '<div style="font-size:11px;font-weight:600;color:' + st.color + ';white-space:nowrap;padding:4px 10px;border:1px solid ' + st.color + '33;flex-shrink:0">' +
          st.label +
        '</div>';

      container.appendChild(card);
    });

  } catch (e) {
    console.error('[History]', e);
    container.innerHTML = '<p style="color:var(--error,#e74c3c);font-size:13px;padding:20px 0;text-align:center">Gagal memuat history.</p>';
  }
}

// ── LOAD RESERVASI PENDING ────────────────────────────────────
async function loadPendingReservations() {
  var container = document.getElementById('reservasiList');
  var badge     = document.getElementById('pendingBadge');
  if (!container) return;

  container.innerHTML = '<p style="color:var(--white-mute);font-size:13px;padding:20px 0;text-align:center">Memuat reservasi...</p>';

  try {
    var res  = await fetch(API_BASE + '/reservations?status=pending', { credentials: 'include' });
    var data = await res.json();

    if (!data.success) {
      container.innerHTML = '<p style="color:var(--error,#e74c3c);font-size:13px;padding:20px 0;text-align:center">' + (data.message || 'Gagal memuat.') + '</p>';
      return;
    }

    var list = data.reservations || [];

    // Update badge
    if (badge) {
      badge.textContent = list.length;
      badge.style.display = list.length > 0 ? 'inline-flex' : 'none';
    }

    if (list.length === 0) {
      container.innerHTML = '<div class="reservasi-empty"><p>✅ Tidak ada reservasi pending saat ini.</p></div>';
      return;
    }

    container.innerHTML = '';

    list.forEach(function(r) {
      var dt  = parseWIB(r.start_time);
      var pad = function(n) { return String(n).padStart(2, '0'); };
      var dayNames = ['Min','Sen','Sel','Rab','Kam','Jum','Sab'];
      var timeStr  = dayNames[dt.getDay()] + ' ' + pad(dt.getDate()) + '/' + pad(dt.getMonth()+1) +
                     ' · ' + pad(dt.getHours()) + ':' + pad(dt.getMinutes());
      var durasiStr = r.duration_hours >= 5 ? 'Loss Table' : (r.duration_hours ? r.duration_hours + ' Jam' : 'Loss Table');
      var createdAt = parseWIB(r.created_at);
      var createdStr = pad(createdAt.getHours()) + ':' + pad(createdAt.getMinutes()) + ' · ' +
                       pad(createdAt.getDate()) + '/' + pad(createdAt.getMonth()+1);

      var card = document.createElement('div');
      card.className = 'reservasi-card';
      card.innerHTML =
        '<div class="res-card-header">' +
          '<span class="res-ref">#' + esc(r.booking_ref) + '</span>' +
          '<span class="res-created">Masuk: ' + createdStr + '</span>' +
        '</div>' +
        '<div class="res-card-body">' +
          '<div class="res-info-row"><span class="res-icon">👤</span><span>' + esc(r.guest_name) + '</span></div>' +
          '<div class="res-info-row"><span class="res-icon">📱</span><span>+' + esc(r.wa_number) + '</span></div>' +
          '<div class="res-info-row"><span class="res-icon">🎯</span><span>' + esc(r.table_label) + ' — ' + esc(r.brand) + ' (Lt.' + esc(String(r.floor)) + ')</span></div>' +
          '<div class="res-info-row"><span class="res-icon">🕐</span><span>' + timeStr + '</span></div>' +
          '<div class="res-info-row"><span class="res-icon">⏳</span><span>' + durasiStr + '</span></div>' +
          (r.notes ? '<div class="res-info-row"><span class="res-icon">📄</span><span>' + esc(r.notes) + '</span></div>' : '') +
        '</div>' +
        '<div class="res-card-actions">' +
          '<button class="btn-res-tolak" data-id="' + r.id + '" aria-label="Tolak booking ' + esc(r.booking_ref) + '">✕ Tolak</button>' +
          '<button class="btn-res-konfirmasi" data-id="' + r.id + '" aria-label="Konfirmasi booking ' + esc(r.booking_ref) + '">✓ Konfirmasi</button>' +
        '</div>';

      container.appendChild(card);
    });

    // Event handlers tombol konfirmasi & tolak
    container.querySelectorAll('.btn-res-konfirmasi').forEach(function(btn) {
      btn.addEventListener('click', async function() {
        var id = parseInt(btn.dataset.id);
        await updateBookingStatus(id, 'confirmed', null, btn);
      });
    });
    container.querySelectorAll('.btn-res-tolak').forEach(function(btn) {
      btn.addEventListener('click', async function() {
        var id = parseInt(btn.dataset.id);

        // Dialog pilih alasan penolakan
        var alasan = await showAlasanDialog();
        if (!alasan) return; // batal

        await updateBookingStatus(id, 'cancelled', alasan, btn);
      });
    });

  } catch (e) {
    console.error('[Reservasi]', e);
    container.innerHTML = '<p style="color:var(--error,#e74c3c);font-size:13px;padding:20px 0;text-align:center">Gagal memuat. Cek koneksi server.</p>';
  }
}

// Dialog pilih alasan penolakan — returns Promise<string|null>
function showAlasanDialog() {
  return new Promise(function(resolve) {
    // Hapus dialog lama jika ada
    var old = document.getElementById('alasanDialog');
    if (old) old.remove();

    var overlay = document.createElement('div');
    overlay.id = 'alasanDialog';
    overlay.style.cssText = [
      'position:fixed;inset:0;z-index:9999',
      'background:rgba(0,0,0,0.75)',
      'display:flex;align-items:center;justify-content:center',
      'padding:20px',
    ].join(';');

    overlay.innerHTML =
      '<div style="background:var(--dark-2);border:1px solid var(--dark-4);padding:28px 24px;max-width:360px;width:100%">' +
        '<p style="font-size:9px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:var(--gold-dim);margin-bottom:10px">Tolak Booking</p>' +
        '<p style="font-size:14px;color:var(--white);margin-bottom:20px;line-height:1.5">Pilih alasan penolakan.<br><span style="font-size:11px;color:var(--white-mute)">Pelanggan akan dinotifikasi via WhatsApp.</span></p>' +
        '<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px">' +
          '<button class="alasan-opt" data-val="spam"         style="' + _alasanBtnStyle() + '">Spam / Percobaan berulang</button>' +
          '<button class="alasan-opt" data-val="data_invalid" style="' + _alasanBtnStyle() + '">Data tidak valid</button>' +
          '<button class="alasan-opt" data-val="meja_error"   style="' + _alasanBtnStyle() + '">Kesalahan ketersediaan meja</button>' +
          '<button class="alasan-opt" data-val="lainnya"      style="' + _alasanBtnStyle() + '">Lainnya</button>' +
        '</div>' +
        '<button id="alasanBatal" style="width:100%;padding:9px;background:none;border:1px solid var(--dark-4);color:var(--white-mute);font-family:var(--font-body);font-size:12px;cursor:pointer">Batal</button>' +
      '</div>';

    document.body.appendChild(overlay);

    overlay.querySelectorAll('.alasan-opt').forEach(function(btn) {
      btn.addEventListener('click', function() {
        overlay.remove();
        resolve(btn.dataset.val);
      });
    });
    document.getElementById('alasanBatal').addEventListener('click', function() {
      overlay.remove();
      resolve(null);
    });
    overlay.addEventListener('click', function(e) {
      if (e.target === overlay) { overlay.remove(); resolve(null); }
    });
  });
}

function _alasanBtnStyle() {
  return [
    'padding:10px 14px',
    'background:var(--dark-3)',
    'border:1px solid var(--dark-4)',
    'color:var(--white-dim)',
    'font-family:var(--font-body)',
    'font-size:12.5px',
    'text-align:left',
    'cursor:pointer',
    'transition:border-color .15s,background .15s',
  ].join(';');
}

async function updateBookingStatus(id, status, alasan, btn) {
  if (btn) { btn.disabled = true; btn.textContent = '...'; }

  try {
    var res  = await fetch(API_BASE + '/reservations/' + id, {
      method:      'PATCH',
      headers:     { 'Content-Type': 'application/json' },
      credentials: 'include',
      body:        JSON.stringify({ status, alasan: alasan || undefined }),
    });
    var data = await res.json();

    if (data.success) {
      showToast(
        status === 'confirmed' ? '✓ Booking dikonfirmasi. WA terkirim ke pelanggan.' : '✕ Booking ditolak.',
        status === 'confirmed' ? 'success' : 'error'
      );
      await fetchTableStatus();
      renderAll();
      await loadPendingReservations();
    } else {
      showToast(data.message || 'Gagal update booking.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = status === 'confirmed' ? '✓ Konfirmasi' : '✕ Tolak'; }    }
  } catch (e) {
    showToast('Gagal terhubung ke server.', 'error');
    if (btn) { btn.disabled = false; btn.textContent = status === 'confirmed' ? '✓ Konfirmasi' : '✕ Tolak'; }
  }
}

// Update openCashierPanel untuk load badge pending
var _origOpenCashierPanel = openCashierPanel;
openCashierPanel = function() {
  if (!_session) { openLoginModal(); return; }
  document.getElementById('cashierWelcome').textContent = _session.name + ' · ' + _session.role;
  var accBtn = document.getElementById('openAccountsBtn');
  accBtn.style.display = _session.role === 'admin' ? 'inline-flex' : 'none';
  _pendingStatus = {};

  // Reset ke tab Meja saat buka panel
  var tabMeja   = document.getElementById('tabMeja');
  var tabRes    = document.getElementById('tabReservasi');
  var panelMeja = document.getElementById('panelMeja');
  var panelRes  = document.getElementById('panelReservasi');
  if (tabMeja)   { tabMeja.classList.add('active');     tabMeja.setAttribute('aria-selected', 'true'); }
  if (tabRes)    { tabRes.classList.remove('active');   tabRes.setAttribute('aria-selected', 'false'); }
  if (panelMeja) panelMeja.style.display = '';
  if (panelRes)  panelRes.style.display  = 'none';

  renderCashierGrid(cashierGridL1, TABLES_L1);
  renderCashierGrid(cashierGridL2, TABLES_L2);
  cashierModal.classList.add('open');

  // Load badge pending reservasi
  loadPendingBadge();
};

async function loadPendingBadge() {
  try {
    var res  = await fetch(API_BASE + '/reservations?status=pending', { credentials: 'include' });
    var data = await res.json();
    var badge = document.getElementById('pendingBadge');
    var dot   = document.getElementById('navbarPendingDot');
    if (data.success) {
      var count = (data.reservations || []).length;
      if (badge) { badge.textContent = count; badge.style.display = count > 0 ? 'inline-flex' : 'none'; }
      if (dot)   { dot.classList.toggle('visible', count > 0); }
    }
  } catch (e) {  }
}

// ── INIT ──────────────────────────────────────────────────────
(async function init() {
  await fetchAvailability(null, null); 
  await fetchSession();                
  updateNavbarAuthState();
  initCashierTabs();                   // inisialisasi tab panel kasir

  // Polling: refresh status meja real-time setiap 15 detik
  setInterval(async function() {
  
    var timeVal  = document.getElementById('bookingTime').value;
    var duration = document.getElementById('duration').value;

    if (timeVal && duration) {
   
      var dt = new Date(timeVal);
      if (!isNaN(dt.getTime())) {
        await fetchAvailability(formatLocalISO(dt), parseFloat(duration));
      }
    } else {
      // Tidak ada filter → refresh real-time
      await fetchAvailability(null, null);
      renderPublicGrid(tablesGridL1, TABLES_L1);
      renderPublicGrid(tablesGridL2, TABLES_L2);
      renderTableSelect();
    }

    // Refresh cashier grid juga jika panel sedang terbuka
    if (cashierModal.classList.contains('open')) {
      renderCashierGrid(cashierGridL1, TABLES_L1);
      renderCashierGrid(cashierGridL2, TABLES_L2);
    }
  }, 15000);
})();