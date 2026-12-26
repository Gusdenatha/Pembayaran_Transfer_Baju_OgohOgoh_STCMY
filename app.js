/* ==========================================================================
   Rekap Pembayaran Transfer Baju STT (Acara Ogoh-ogoh)
   Vanilla JS + IndexedDB ("RekapBajuSTT_DB" / object store "transaksi")
   ========================================================================== */

(() => {
  'use strict';

  const DB_NAME = 'RekapBajuSTT_DB';
  const DB_VERSION = 1;
  const STORE_NAME = 'transaksi';
  const KLOTER_1_CUTOFF = '2027-01-15'; // <= 15 Januari 2027 -> kloter-1

  const KLOTER_LABELS = {
    'kloter-1': 'Kloter 1 (s.d. 15 Jan)',
    'kloter-2': 'Kloter 2 (Setelah 15 Jan)',
  };

  const KLOTER_SHORT_LABELS = {
    'kloter-1': 'Kloter 1',
    'kloter-2': 'Kloter 2',
  };

  // State
  let db = null;
  let allTransactions = [];
  let filteredTransactions = [];
  let activeFilters = {
    kloter: 'all',
    status: 'all',
    search: '',
  };

  let selectedProofFile = null;
  let previewObjectUrl = null;

  let editProofMode = 'keep'; // 'keep' | 'add-pelunasan' | 'replace'
  let editProofFile = null;
  let editPreviewObjectUrl = null;

  let modalBuktiState = {
    record: null,
    activeTab: 'utama',
    objectUrls: [],
  };

  // DOM Cache
  const els = {
    // Header
    btnExport: document.getElementById('btn-export'),
    btnImport: document.getElementById('btn-import'),
    importFileInput: document.getElementById('import-file-input'),
    btnCopyWa: document.getElementById('btn-copy-wa'),

    // Summary
    statTotalUang: document.getElementById('stat-total-uang'),
    statFilterHint: document.getElementById('stat-filter-hint'),
    statTotalTransaksi: document.getElementById('stat-total-transaksi'),
    statKloterBreakdown: document.getElementById('stat-kloter-breakdown'),
    statCountLunas: document.getElementById('stat-count-lunas'),
    statCountDp: document.getElementById('stat-count-dp'),
    statProgressLunas: document.getElementById('stat-progress-lunas'),

    // Form
    btnToggleForm: document.getElementById('btn-toggle-form'),
    formBody: document.getElementById('form-body'),
    formTransaksi: document.getElementById('form-transaksi'),
    inputNama: document.getElementById('input-nama'),
    inputKloter: document.getElementById('input-kloter'),
    kloterAutoBadge: document.getElementById('kloter-auto-badge'),
    inputStatus: document.getElementById('input-status'),
    inputNominal: document.getElementById('input-nominal'),
    inputCatatan: document.getElementById('input-catatan'),
    inputBukti: document.getElementById('input-bukti'),
    uploadDropzone: document.getElementById('upload-dropzone'),
    uploadPlaceholder: document.getElementById('upload-placeholder'),
    uploadPreview: document.getElementById('upload-preview'),
    previewImg: document.getElementById('preview-img'),
    previewFilename: document.getElementById('preview-filename'),
    previewFilesize: document.getElementById('preview-filesize'),
    btnChangeBukti: document.getElementById('btn-change-bukti'),
    btnRemoveBukti: document.getElementById('btn-remove-bukti'),
    btnResetForm: document.getElementById('btn-reset-form'),
    btnSubmitForm: document.getElementById('btn-submit-form'),
    errNama: document.getElementById('err-nama'),
    errKloter: document.getElementById('err-kloter'),
    errStatus: document.getElementById('err-status'),
    errNominal: document.getElementById('err-nominal'),
    errBukti: document.getElementById('err-bukti'),

    // Filters & Table
    kloterPills: document.querySelectorAll('.kloter-pill'),
    filterStatus: document.getElementById('filter-status'),
    searchNama: document.getElementById('search-nama'),
    btnClearSearch: document.getElementById('btn-clear-search'),
    btnResetFilters: document.getElementById('btn-reset-filters'),
    tableResultCount: document.getElementById('table-result-count'),
    tableWrapper: document.getElementById('table-wrapper'),
    tbodyTransaksi: document.getElementById('tbody-transaksi'),
    emptyState: document.getElementById('empty-state'),
    emptyStateTitle: document.getElementById('empty-state-title'),
    emptyStateDesc: document.getElementById('empty-state-desc'),
    emptyResetBtn: document.getElementById('empty-reset-btn'),

    // Modal Bukti
    modalBukti: document.getElementById('modal-bukti'),
    buktiModalTitle: document.getElementById('bukti-modal-title'),
    buktiModalSubtitle: document.getElementById('bukti-modal-subtitle'),
    buktiTabs: document.getElementById('bukti-tabs'),
    buktiModalImg: document.getElementById('bukti-modal-img'),
    buktiModalMeta: document.getElementById('bukti-modal-meta'),
    btnDownloadBukti: document.getElementById('btn-download-bukti'),

    // Modal Edit
    modalEdit: document.getElementById('modal-edit'),
    formEdit: document.getElementById('form-edit'),
    editId: document.getElementById('edit-id'),
    editNama: document.getElementById('edit-nama'),
    editKloter: document.getElementById('edit-kloter'),
    editStatus: document.getElementById('edit-status'),
    editNominal: document.getElementById('edit-nominal'),
    editCatatan: document.getElementById('edit-catatan'),
    editBuktiMode: document.getElementById('edit-bukti-mode'),
    editUploadArea: document.getElementById('edit-upload-area'),
    editUploadLabel: document.getElementById('edit-upload-label'),
    editInputBukti: document.getElementById('edit-input-bukti'),
    editPreviewWrap: document.getElementById('edit-preview-wrap'),
    editPreviewImg: document.getElementById('edit-preview-img'),
    editPreviewName: document.getElementById('edit-preview-name'),
    editPreviewSize: document.getElementById('edit-preview-size'),
    errEditNama: document.getElementById('err-edit-nama'),
    errEditNominal: document.getElementById('err-edit-nominal'),
    errEditBukti: document.getElementById('err-edit-bukti'),
    btnSaveEdit: document.getElementById('btn-save-edit'),

    // Modal Confirm
    modalConfirm: document.getElementById('modal-confirm'),
    confirmTitle: document.getElementById('confirm-title'),
    confirmIconWrap: document.getElementById('confirm-icon-wrap'),
    confirmMessage: document.getElementById('confirm-message'),
    confirmExtra: document.getElementById('confirm-extra'),
    btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
    btnConfirmAlt: document.getElementById('btn-confirm-alt'),
    btnConfirmOk: document.getElementById('btn-confirm-ok'),

    // Toast
    toastContainer: document.getElementById('toast-container'),
  };

  /* ========================================================================
     Utilities
     ======================================================================== */
  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getLocalDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getDefaultKloter() {
    return getLocalDateKey() <= KLOTER_1_CUTOFF ? 'kloter-1' : 'kloter-2';
  }

  function formatRupiah(amount) {
    const num = Math.round(Number(amount) || 0);
    return 'Rp ' + num.toLocaleString('id-ID');
  }

  function formatThousands(digits) {
    if (!digits) return '';
    const clean = String(digits).replace(/\D/g, '');
    if (!clean) return '';
    return Number(clean).toLocaleString('id-ID');
  }

  function parseNominal(inputValue) {
    const clean = String(inputValue ?? '').replace(/\D/g, '');
    return clean ? parseInt(clean, 10) : 0;
  }

  function formatFileSize(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatTanggalID(isoString) {
    const date = isoString ? new Date(isoString) : new Date();
    if (Number.isNaN(date.getTime())) return '-';
    const tanggal = date.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const jam = date
      .toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
      .replace(':', '.');
    return `${tanggal}, ${jam}`;
  }

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `trx_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast is-${type}`;
    const iconName =
      type === 'success' ? 'check-circle-2' : type === 'error' ? 'alert-circle' : 'info';
    toast.innerHTML = `<i data-lucide="${iconName}"></i><span>${escapeHtml(message)}</span>`;
    els.toastContainer.appendChild(toast);
    refreshIcons();

    setTimeout(() => {
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 220);
    }, 3200);
  }

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      if (!blob) {
        resolve(null);
        return;
      }
      if (typeof blob === 'string') {
        resolve(blob);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('Gagal membaca file gambar'));
      reader.readAsDataURL(blob);
    });
  }

  function dataURLToBlob(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
      return null;
    }
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const mimeMatch = parts[0].match(/data:([^;]+);base64/i);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binary = atob(parts[1]);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  }

  function sanitizeFilename(name) {
    return String(name || 'bukti-transfer')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'bukti-transfer';
  }

  function bindCurrencyInput(inputEl) {
    inputEl.addEventListener('input', () => {
      const digits = inputEl.value.replace(/\D/g, '');
      const formatted = formatThousands(digits);
      inputEl.value = formatted;
    });
  }

  /* ========================================================================
     IndexedDB Layer ("RekapBajuSTT_DB" / "transaksi")
     ======================================================================== */
  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('Browser tidak mendukung IndexedDB.'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (event) => {
        const database = event.target.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('kloter', 'kloter', { unique: false });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };

      req.onsuccess = (event) => {
        resolve(event.target.result);
      };

      req.onerror = (event) => {
        reject(event.target.error || new Error('Gagal membuka database IndexedDB.'));
      };
    });
  }

  function idbGetAll() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error('Gagal memuat data transaksi.'));
    });
  }

  function idbPut(record) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(record);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Gagal menyimpan data ke IndexedDB.'));
    });
  }

  function idbDelete(id) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Gagal menghapus transaksi.'));
    });
  }

  function idbBulkPut(records, replaceAll = false) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);

      if (replaceAll) {
        store.clear();
      }

      for (const rec of records) {
        store.put(rec);
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Gagal memulihkan data ke IndexedDB.'));
    });
  }

  async function loadTransactions() {
    const records = await idbGetAll();
    allTransactions = records.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    applyFiltersAndRender();
  }

  /* ========================================================================
     Filtering, Summary Cards & Rendering
     ======================================================================== */
  function isFilterActive() {
    return (
      activeFilters.kloter !== 'all' ||
      activeFilters.status !== 'all' ||
      activeFilters.search.trim() !== ''
    );
  }

  function getActiveFilterDescription() {
    const parts = [];
    if (activeFilters.kloter !== 'all') {
      parts.push(KLOTER_SHORT_LABELS[activeFilters.kloter] || activeFilters.kloter);
    } else {
      parts.push('Semua Kloter');
    }
    if (activeFilters.status !== 'all') {
      parts.push(`Status ${activeFilters.status}`);
    }
    if (activeFilters.search.trim()) {
      parts.push(`"${activeFilters.search.trim()}"`);
    }
    return parts.join(' • ');
  }

  function applyFiltersAndRender() {
    const q = activeFilters.search.trim().toLowerCase();

    filteredTransactions = allTransactions.filter((item) => {
      if (activeFilters.kloter !== 'all' && item.kloter !== activeFilters.kloter) {
        return false;
      }
      if (activeFilters.status !== 'all' && item.status !== activeFilters.status) {
        return false;
      }
      if (q) {
        const matchName = String(item.namaPemesan || '').toLowerCase().includes(q);
        const matchNote = String(item.catatan || '').toLowerCase().includes(q);
        if (!matchName && !matchNote) return false;
      }
      return true;
    });

    renderSummaryCards();
    renderTable();
    els.btnResetFilters.classList.toggle('hidden', !isFilterActive());
  }

  function renderSummaryCards() {
    let totalUang = 0;
    let countLunas = 0;
    let countDp = 0;
    let countK1 = 0;
    let countK2 = 0;

    for (const item of filteredTransactions) {
      totalUang += Number(item.nominal) || 0;
      if (item.status === 'Lunas') countLunas += 1;
      else countDp += 1;

      if (item.kloter === 'kloter-1') countK1 += 1;
      else countK2 += 1;
    }

    const total = filteredTransactions.length;
    const pctLunas = total > 0 ? Math.round((countLunas / total) * 100) : 0;

    els.statTotalUang.textContent = formatRupiah(totalUang);
    els.statFilterHint.textContent = isFilterActive()
      ? `Filter: ${getActiveFilterDescription()}`
      : 'Menampilkan semua data';

    els.statTotalTransaksi.textContent = `${total} Pemesan`;
    els.statKloterBreakdown.textContent = `Kloter 1: ${countK1} · Kloter 2: ${countK2}`;

    els.statCountLunas.textContent = String(countLunas);
    els.statCountDp.textContent = String(countDp);
    els.statProgressLunas.style.width = `${pctLunas}%`;
  }

  function renderTable() {
    const total = filteredTransactions.length;
    els.tableResultCount.textContent = isFilterActive()
      ? `${total} dari ${allTransactions.length} transaksi sesuai filter`
      : `${total} transaksi tersimpan`;

    if (total === 0) {
      els.tbodyTransaksi.innerHTML = '';
      els.tableWrapper.classList.add('hidden');
      els.emptyState.classList.remove('hidden');

      if (allTransactions.length === 0) {
        els.emptyStateTitle.textContent = 'Belum Ada Data Pembayaran';
        els.emptyStateDesc.textContent =
          'Tambahkan transaksi transfer pertama menggunakan form di atas untuk mulai merekap.';
        els.emptyResetBtn.classList.add('hidden');
      } else {
        els.emptyStateTitle.textContent = 'Tidak Ada Transaksi yang Cocok';
        els.emptyStateDesc.textContent =
          'Coba ubah filter kloter, status pembayaran, atau kata kunci pencarian Anda.';
        els.emptyResetBtn.classList.remove('hidden');
      }
      refreshIcons();
      return;
    }

    els.tableWrapper.classList.remove('hidden');
    els.emptyState.classList.add('hidden');

    const rowsHtml = filteredTransactions
      .map((item, idx) => {
        const isLunas = item.status === 'Lunas';
        const statusClass = isLunas ? 'status-lunas' : 'status-dp';
        const kloterShort = KLOTER_SHORT_LABELS[item.kloter] || item.kloter;
        const kloterExtraClass = item.kloter === 'kloter-2' ? 'is-kloter-2' : '';
        const hasPelunasan = Boolean(item.buktiPelunasanBlob || item.buktiPelunasanDataUrl);
        const noteHtml = item.catatan
          ? `<span class="cell-note"><i data-lucide="sticky-note"></i>${escapeHtml(item.catatan)}</span>`
          : '';
        const proofBadge = hasPelunasan ? `<span class="bukti-count-dot" title="Memiliki 2 bukti (awal & pelunasan)">2</span>` : '';

        return `
          <tr>
            <td class="col-no" data-label="No">${idx + 1}</td>
            <td data-label="Nama Pemesan">
              <div class="cell-name">
                <strong>${escapeHtml(item.namaPemesan)}</strong>
                ${noteHtml}
              </div>
            </td>
            <td data-label="Kloter">
              <span class="kloter-badge ${kloterExtraClass}">${escapeHtml(kloterShort)}</span>
            </td>
            <td data-label="Status">
              <span class="status-badge ${statusClass}">${escapeHtml(item.status)}</span>
            </td>
            <td class="col-nominal" data-label="Nominal">
              <span class="cell-nominal-val">${escapeHtml(formatRupiah(item.nominal))}</span>
            </td>
            <td data-label="Tanggal Input">
              <span class="cell-date">${escapeHtml(formatTanggalID(item.createdAt))}</span>
            </td>
            <td class="col-aksi" data-label="Aksi">
              <div class="row-actions">
                <button
                  type="button"
                  class="btn btn-subtle btn-xs btn-view-bukti"
                  data-action="view"
                  data-id="${escapeHtml(item.id)}"
                >
                  <i data-lucide="image"></i>
                  <span>Lihat Bukti</span>
                  ${proofBadge}
                </button>
                <button
                  type="button"
                  class="btn btn-outline btn-icon-action"
                  data-action="edit"
                  data-id="${escapeHtml(item.id)}"
                  title="Edit Status / Nominal"
                  aria-label="Edit ${escapeHtml(item.namaPemesan)}"
                >
                  <i data-lucide="pencil"></i>
                </button>
                <button
                  type="button"
                  class="btn btn-danger-ghost btn-icon-action"
                  data-action="delete"
                  data-id="${escapeHtml(item.id)}"
                  title="Hapus Transaksi"
                  aria-label="Hapus ${escapeHtml(item.namaPemesan)}"
                >
                  <i data-lucide="trash-2"></i>
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    els.tbodyTransaksi.innerHTML = rowsHtml;
    refreshIcons();
  }

  /* ========================================================================
     Add Transaction Form
     ======================================================================== */
  function setAutoKloter() {
    els.inputKloter.value = getDefaultKloter();
    els.kloterAutoBadge.classList.remove('hidden');
  }

  function clearFormErrors() {
    els.errNama.textContent = '';
    els.errKloter.textContent = '';
    els.errStatus.textContent = '';
    els.errNominal.textContent = '';
    els.errBukti.textContent = '';
    els.inputNama.classList.remove('is-invalid');
    els.inputKloter.classList.remove('is-invalid');
    els.inputStatus.classList.remove('is-invalid');
    els.inputNominal.classList.remove('is-invalid');
    els.uploadDropzone.classList.remove('is-invalid');
  }

  function setProofPreview(file) {
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      els.errBukti.textContent = 'File harus berupa gambar (JPG, PNG, WEBP, dll.).';
      els.uploadDropzone.classList.add('is-invalid');
      return;
    }

    clearProofPreview();
    selectedProofFile = file;
    previewObjectUrl = URL.createObjectURL(file);
    els.previewImg.src = previewObjectUrl;
    els.previewFilename.textContent = file.name || 'bukti-transfer.jpg';
    els.previewFilesize.textContent = formatFileSize(file.size);
    els.uploadPlaceholder.classList.add('hidden');
    els.uploadPreview.classList.remove('hidden');
    els.errBukti.textContent = '';
    els.uploadDropzone.classList.remove('is-invalid');
    refreshIcons();
  }

  function clearProofPreview() {
    selectedProofFile = null;
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
    els.inputBukti.value = '';
    els.previewImg.removeAttribute('src');
    els.uploadPreview.classList.add('hidden');
    els.uploadPlaceholder.classList.remove('hidden');
  }

  function resetAddForm() {
    els.formTransaksi.reset();
    clearProofPreview();
    clearFormErrors();
    setAutoKloter();
  }

  async function handleAddSubmit(event) {
    event.preventDefault();
    clearFormErrors();

    const nama = els.inputNama.value.trim();
    const kloter = els.inputKloter.value;
    const status = els.inputStatus.value;
    const nominal = parseNominal(els.inputNominal.value);
    const catatan = els.inputCatatan.value.trim();

    let firstInvalid = null;

    if (!nama) {
      els.errNama.textContent = 'Nama pemesan wajib diisi.';
      els.inputNama.classList.add('is-invalid');
      firstInvalid = firstInvalid || els.inputNama;
    }
    if (!kloter) {
      els.errKloter.textContent = 'Pilih kloter pembayaran.';
      els.inputKloter.classList.add('is-invalid');
      firstInvalid = firstInvalid || els.inputKloter;
    }
    if (!status) {
      els.errStatus.textContent = 'Pilih status pembayaran.';
      els.inputStatus.classList.add('is-invalid');
      firstInvalid = firstInvalid || els.inputStatus;
    }
    if (!nominal || nominal <= 0) {
      els.errNominal.textContent = 'Nominal transfer wajib diisi dan lebih dari Rp 0.';
      els.inputNominal.classList.add('is-invalid');
      firstInvalid = firstInvalid || els.inputNominal;
    }
    if (!selectedProofFile) {
      els.errBukti.textContent = 'Bukti transfer wajib diunggah.';
      els.uploadDropzone.classList.add('is-invalid');
      firstInvalid = firstInvalid || els.uploadDropzone;
    }

    if (firstInvalid) {
      firstInvalid.focus();
      showToast('Lengkapi semua kolom wajib terlebih dahulu.', 'error');
      return;
    }

    const record = {
      id: generateId(),
      namaPemesan: nama,
      kloter,
      status,
      nominal,
      catatan,
      buktiBlob: selectedProofFile,
      buktiName: selectedProofFile.name || 'bukti-transfer.jpg',
      buktiType: selectedProofFile.type || 'image/jpeg',
      buktiSize: selectedProofFile.size || 0,
      buktiPelunasanBlob: null,
      buktiPelunasanName: '',
      buktiPelunasanType: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      els.btnSubmitForm.disabled = true;
      await idbPut(record);
      await loadTransactions();
      resetAddForm();
      showToast(`Pembayaran atas nama ${nama} berhasil disimpan!`, 'success');
    } catch (err) {
      console.error(err);
      showToast('Gagal menyimpan transaksi ke IndexedDB.', 'error');
    } finally {
      els.btnSubmitForm.disabled = false;
    }
  }

  /* ========================================================================
     Modals Helpers
     ======================================================================== */
  function openModal(modalEl) {
    modalEl.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    refreshIcons();
  }

  function closeModal(modalEl) {
    modalEl.classList.add('hidden');
    const anyOpen = document.querySelector('.modal-overlay:not(.hidden)');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
    if (modalEl === els.modalBukti) {
      cleanupBuktiModalUrls();
    }
    if (modalEl === els.modalEdit) {
      cleanupEditPreviewUrl();
    }
  }

  /* ========================================================================
     Modal Lihat Bukti Transfer
     ======================================================================== */
  function cleanupBuktiModalUrls() {
    for (const url of modalBuktiState.objectUrls) {
      URL.revokeObjectURL(url);
    }
    modalBuktiState.objectUrls = [];
    els.buktiModalImg.removeAttribute('src');
  }

  function resolveProofSrc(record, which) {
    const blob = which === 'pelunasan' ? record.buktiPelunasanBlob : record.buktiBlob;
    const dataUrl = which === 'pelunasan' ? record.buktiPelunasanDataUrl : record.buktiDataUrl;
    if (blob instanceof Blob) {
      const objUrl = URL.createObjectURL(blob);
      modalBuktiState.objectUrls.push(objUrl);
      return objUrl;
    }
    return dataUrl || '';
  }

  function renderBuktiTab(which) {
    const rec = modalBuktiState.record;
    if (!rec) return;
    modalBuktiState.activeTab = which;

    const buttons = els.buktiTabs.querySelectorAll('.bukti-tab');
    buttons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.buktiTab === which);
    });

    const src = resolveProofSrc(rec, which);
    els.buktiModalImg.src = src;
    els.buktiModalImg.alt =
      which === 'pelunasan'
        ? `Bukti pelunasan ${rec.namaPemesan}`
        : `Bukti transfer ${rec.namaPemesan}`;
  }

  function openBuktiModal(id) {
    const rec = allTransactions.find((t) => t.id === id);
    if (!rec) return;

    cleanupBuktiModalUrls();
    modalBuktiState.record = rec;

    const hasPelunasan = Boolean(rec.buktiPelunasanBlob || rec.buktiPelunasanDataUrl);
    els.buktiModalTitle.textContent = `Bukti Transfer — ${rec.namaPemesan}`;
    els.buktiModalSubtitle.textContent = `${KLOTER_LABELS[rec.kloter] || rec.kloter} · ${formatTanggalID(rec.createdAt)}`;

    els.buktiTabs.classList.toggle('hidden', !hasPelunasan);
    renderBuktiTab(hasPelunasan ? 'pelunasan' : 'utama');

    const statusBadgeClass = rec.status === 'Lunas' ? 'status-lunas' : 'status-dp';
    const noteBlock = rec.catatan
      ? `<div class="meta-item" style="grid-column: 1 / -1;"><span>Catatan</span><strong>${escapeHtml(rec.catatan)}</strong></div>`
      : '';

    els.buktiModalMeta.innerHTML = `
      <div class="meta-item">
        <span>Nominal Transfer</span>
        <strong>${escapeHtml(formatRupiah(rec.nominal))}</strong>
      </div>
      <div class="meta-item">
        <span>Status Pembayaran</span>
        <div><span class="status-badge ${statusBadgeClass}">${escapeHtml(rec.status)}</span></div>
      </div>
      ${noteBlock}
    `;

    openModal(els.modalBukti);
  }

  function downloadActiveBukti() {
    const rec = modalBuktiState.record;
    const src = els.buktiModalImg.src;
    if (!rec || !src) return;

    const suffix = modalBuktiState.activeTab === 'pelunasan' ? 'pelunasan' : 'awal';
    const rawName =
      modalBuktiState.activeTab === 'pelunasan' ? rec.buktiPelunasanName : rec.buktiName;
    const extMatch = String(rawName || '').match(/\.([a-z0-9]{2,5})$/i);
    const ext = extMatch ? extMatch[1] : 'jpg';
    const filename = `bukti-${sanitizeFilename(rec.namaPemesan)}-${suffix}.${ext}`;

    const a = document.createElement('a');
    a.href = src;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('Gambar bukti transfer diunduh.', 'info');
  }

  /* ========================================================================
     Modal Edit Transaksi
     ======================================================================== */
  function cleanupEditPreviewUrl() {
    editProofFile = null;
    if (editPreviewObjectUrl) {
      URL.revokeObjectURL(editPreviewObjectUrl);
      editPreviewObjectUrl = null;
    }
    els.editInputBukti.value = '';
    els.editPreviewImg.removeAttribute('src');
    els.editPreviewWrap.classList.add('hidden');
  }

  function setEditProofMode(mode) {
    editProofMode = mode;
    const buttons = els.editBuktiMode.querySelectorAll('.seg-btn');
    buttons.forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === mode));

    els.errEditBukti.textContent = '';
    if (mode === 'keep') {
      els.editUploadArea.classList.add('hidden');
      cleanupEditPreviewUrl();
    } else {
      els.editUploadArea.classList.remove('hidden');
      els.editUploadLabel.textContent =
        mode === 'add-pelunasan' ? 'Pilih gambar bukti pelunasan' : 'Pilih gambar pengganti bukti utama';
    }
  }

  function openEditModal(id) {
    const rec = allTransactions.find((t) => t.id === id);
    if (!rec) return;

    els.editId.value = rec.id;
    els.editNama.value = rec.namaPemesan;
    els.editKloter.value = rec.kloter;
    els.editStatus.value = rec.status;
    els.editNominal.value = formatThousands(String(rec.nominal));
    els.editCatatan.value = rec.catatan || '';
    els.errEditNama.textContent = '';
    els.errEditNominal.textContent = '';
    els.errEditBukti.textContent = '';
    els.editNama.classList.remove('is-invalid');
    els.editNominal.classList.remove('is-invalid');

    cleanupEditPreviewUrl();
    setEditProofMode('keep');
    openModal(els.modalEdit);
    els.editNominal.focus();
  }

  async function handleEditSubmit(event) {
    event.preventDefault();
    els.errEditNama.textContent = '';
    els.errEditNominal.textContent = '';
    els.errEditBukti.textContent = '';
    els.editNama.classList.remove('is-invalid');
    els.editNominal.classList.remove('is-invalid');

    const id = els.editId.value;
    const existing = allTransactions.find((t) => t.id === id);
    if (!existing) return;

    const nama = els.editNama.value.trim();
    const kloter = els.editKloter.value;
    const status = els.editStatus.value;
    const nominal = parseNominal(els.editNominal.value);
    const catatan = els.editCatatan.value.trim();

    if (!nama) {
      els.errEditNama.textContent = 'Nama pemesan wajib diisi.';
      els.editNama.classList.add('is-invalid');
      els.editNama.focus();
      return;
    }
    if (!nominal || nominal <= 0) {
      els.errEditNominal.textContent = 'Nominal harus lebih dari Rp 0.';
      els.editNominal.classList.add('is-invalid');
      els.editNominal.focus();
      return;
    }
    if (editProofMode !== 'keep' && !editProofFile) {
      els.errEditBukti.textContent = 'Silakan pilih file gambar atau ubah ke "Pertahankan".';
      return;
    }

    const updated = {
      ...existing,
      namaPemesan: nama,
      kloter,
      status,
      nominal,
      catatan,
      updatedAt: new Date().toISOString(),
    };

    if (editProofMode === 'add-pelunasan' && editProofFile) {
      updated.buktiPelunasanBlob = editProofFile;
      updated.buktiPelunasanName = editProofFile.name || 'bukti-pelunasan.jpg';
      updated.buktiPelunasanType = editProofFile.type || 'image/jpeg';
      delete updated.buktiPelunasanDataUrl;
    } else if (editProofMode === 'replace' && editProofFile) {
      updated.buktiBlob = editProofFile;
      updated.buktiName = editProofFile.name || 'bukti-transfer.jpg';
      updated.buktiType = editProofFile.type || 'image/jpeg';
      updated.buktiSize = editProofFile.size || 0;
      delete updated.buktiDataUrl;
    }

    try {
      els.btnSaveEdit.disabled = true;
      await idbPut(updated);
      await loadTransactions();
      closeModal(els.modalEdit);
      showToast(`Data ${nama} berhasil diperbarui.`, 'success');
    } catch (err) {
      console.error(err);
      showToast('Gagal memperbarui data di IndexedDB.', 'error');
    } finally {
      els.btnSaveEdit.disabled = false;
    }
  }

  /* ========================================================================
     Custom Confirm Dialog
     ======================================================================== */
  function showConfirmDialog({
    title,
    message,
    extraHtml = '',
    okLabel = 'Ya, Hapus',
    okClass = 'btn-danger',
    altLabel = '',
    isInfo = false,
  }) {
    return new Promise((resolve) => {
      els.confirmTitle.textContent = title;
      els.confirmMessage.innerHTML = message;
      els.confirmExtra.innerHTML = extraHtml;
      els.confirmExtra.classList.toggle('hidden', !extraHtml);

      els.confirmIconWrap.classList.toggle('is-info', isInfo);
      els.confirmIconWrap.innerHTML = isInfo
        ? '<i data-lucide="database"></i>'
        : '<i data-lucide="alert-triangle"></i>';

      els.btnConfirmOk.textContent = okLabel;
      els.btnConfirmOk.className = `btn ${okClass}`;

      if (altLabel) {
        els.btnConfirmAlt.textContent = altLabel;
        els.btnConfirmAlt.classList.remove('hidden');
      } else {
        els.btnConfirmAlt.classList.add('hidden');
      }

      const closeXBtn = els.modalConfirm.querySelector('[data-close-modal="modal-confirm"]');
      let settled = false;

      const cleanup = (result) => {
        if (settled) return;
        settled = true;
        els.btnConfirmOk.removeEventListener('click', onOk);
        els.btnConfirmAlt.removeEventListener('click', onAlt);
        els.btnConfirmCancel.removeEventListener('click', onCancel);
        els.modalConfirm.removeEventListener('click', onOverlay);
        if (closeXBtn) closeXBtn.removeEventListener('click', onCancel);
        closeModal(els.modalConfirm);
        resolve(result);
      };

      const onOk = () => cleanup('ok');
      const onAlt = () => cleanup('alt');
      const onCancel = () => cleanup('cancel');
      const onOverlay = (e) => {
        if (e.target === els.modalConfirm) cleanup('cancel');
      };

      els.btnConfirmOk.addEventListener('click', onOk);
      els.btnConfirmAlt.addEventListener('click', onAlt);
      els.btnConfirmCancel.addEventListener('click', onCancel);
      els.modalConfirm.addEventListener('click', onOverlay);
      if (closeXBtn) closeXBtn.addEventListener('click', onCancel);

      openModal(els.modalConfirm);
    });
  }

  async function handleDeleteTransaction(id) {
    const rec = allTransactions.find((t) => t.id === id);
    if (!rec) return;

    const result = await showConfirmDialog({
      title: 'Hapus Transaksi?',
      message: `Yakin ingin menghapus data pembayaran <strong>${escapeHtml(rec.namaPemesan)}</strong> (${escapeHtml(formatRupiah(rec.nominal))})? Tindakan ini tidak dapat dibatalkan.`,
      okLabel: 'Ya, Hapus',
      okClass: 'btn-danger',
      isInfo: false,
    });

    if (result !== 'ok') return;

    try {
      await idbDelete(id);
      await loadTransactions();
      showToast(`Transaksi ${rec.namaPemesan} telah dihapus.`, 'info');
    } catch (err) {
      console.error(err);
      showToast('Gagal menghapus transaksi.', 'error');
    }
  }

  /* ========================================================================
     Backup & Restore JSON
     ======================================================================== */
  async function handleExportJson() {
    if (allTransactions.length === 0) {
      showToast('Belum ada data untuk di-backup.', 'info');
      return;
    }

    try {
      els.btnExport.disabled = true;
      showToast('Menyiapkan file backup JSON...', 'info');

      const serialized = [];
      for (const rec of allTransactions) {
        const buktiDataUrl = await blobToDataURL(rec.buktiBlob || rec.buktiDataUrl);
        const buktiPelunasanDataUrl = await blobToDataURL(
          rec.buktiPelunasanBlob || rec.buktiPelunasanDataUrl
        );

        serialized.push({
          id: rec.id,
          namaPemesan: rec.namaPemesan,
          kloter: rec.kloter,
          status: rec.status,
          nominal: rec.nominal,
          catatan: rec.catatan || '',
          buktiName: rec.buktiName || 'bukti-transfer.jpg',
          buktiType: rec.buktiType || 'image/jpeg',
          buktiSize: rec.buktiSize || 0,
          buktiDataUrl,
          buktiPelunasanName: rec.buktiPelunasanName || '',
          buktiPelunasanType: rec.buktiPelunasanType || '',
          buktiPelunasanDataUrl,
          createdAt: rec.createdAt,
          updatedAt: rec.updatedAt || rec.createdAt,
        });
      }

      const payload = {
        app: 'RekapBajuSTT',
        database: DB_NAME,
        version: 1,
        exportedAt: new Date().toISOString(),
        totalTransaksi: serialized.length,
        transaksi: serialized,
      };

      const jsonStr = JSON.stringify(payload);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const dateStr = getLocalDateKey();
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-rekap-baju-stt-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      showToast(`Backup berhasil (${serialized.length} transaksi).`, 'success');
    } catch (err) {
      console.error(err);
      showToast('Gagal mengekspor data backup JSON.', 'error');
    } finally {
      els.btnExport.disabled = false;
    }
  }

  async function handleImportJsonFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.transaksi)
          ? parsed.transaksi
          : null;

      if (!rawList || rawList.length === 0) {
        showToast('Format JSON tidak valid atau data transaksi kosong.', 'error');
        return;
      }

      const recordsToRestore = rawList
        .filter((item) => item && typeof item === 'object' && item.namaPemesan)
        .map((item) => {
          const buktiBlob = item.buktiDataUrl ? dataURLToBlob(item.buktiDataUrl) : null;
          const pelunasanBlob = item.buktiPelunasanDataUrl
            ? dataURLToBlob(item.buktiPelunasanDataUrl)
            : null;

          return {
            id: item.id || generateId(),
            namaPemesan: String(item.namaPemesan).trim(),
            kloter: item.kloter === 'kloter-2' ? 'kloter-2' : 'kloter-1',
            status: item.status === 'DP' ? 'DP' : 'Lunas',
            nominal: Math.max(0, Number(item.nominal) || 0),
            catatan: String(item.catatan || '').trim(),
            buktiBlob: buktiBlob || null,
            buktiDataUrl: !buktiBlob && item.buktiDataUrl ? item.buktiDataUrl : undefined,
            buktiName: item.buktiName || 'bukti-transfer.jpg',
            buktiType: item.buktiType || (buktiBlob ? buktiBlob.type : 'image/jpeg'),
            buktiSize: item.buktiSize || (buktiBlob ? buktiBlob.size : 0),
            buktiPelunasanBlob: pelunasanBlob || null,
            buktiPelunasanDataUrl:
              !pelunasanBlob && item.buktiPelunasanDataUrl ? item.buktiPelunasanDataUrl : undefined,
            buktiPelunasanName: item.buktiPelunasanName || '',
            buktiPelunasanType:
              item.buktiPelunasanType || (pelunasanBlob ? pelunasanBlob.type : ''),
            createdAt: item.createdAt || new Date().toISOString(),
            updatedAt: item.updatedAt || new Date().toISOString(),
          };
        });

      if (recordsToRestore.length === 0) {
        showToast('Tidak ditemukan transaksi valid di dalam file JSON.', 'error');
        return;
      }

      const choice = await showConfirmDialog({
        title: 'Restore Data JSON',
        message: `Ditemukan <strong>${recordsToRestore.length} transaksi</strong> di file <strong>${escapeHtml(file.name)}</strong>.`,
        extraHtml:
          'Pilih <strong>Gabungkan</strong> untuk menambahkan/memperbarui tanpa menghapus data lama, atau <strong>Ganti Semua</strong> untuk mengganti seluruh isi database.',
        altLabel: 'Gabungkan',
        okLabel: 'Ganti Semua',
        okClass: 'btn-primary',
        isInfo: true,
      });

      if (choice === 'cancel') return;

      const replaceAll = choice === 'ok';
      await idbBulkPut(recordsToRestore, replaceAll);
      await loadTransactions();
      showToast(
        replaceAll
          ? `Database diganti dengan ${recordsToRestore.length} transaksi.`
          : `${recordsToRestore.length} transaksi berhasil digabungkan.`,
        'success'
      );
    } catch (err) {
      console.error(err);
      showToast('Gagal membaca file JSON. Pastikan file backup valid.', 'error');
    }
  }

  /* ========================================================================
     Salin Rekap WhatsApp
     ======================================================================== */
  function buildWhatsAppRecap() {
    const filterInfo = getActiveFilterDescription();
    const todayStr = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    let totalUang = 0;
    let countLunas = 0;
    let countDp = 0;

    const lines = [
      '*REKAP PEMBAYARAN BAJU STT*',
      '_(Acara Ogoh-ogoh)_',
      `Filter: ${filterInfo}`,
      `Tanggal: ${todayStr}`,
      '--------------------------------',
    ];

    filteredTransactions.forEach((item, idx) => {
      totalUang += Number(item.nominal) || 0;
      if (item.status === 'Lunas') countLunas += 1;
      else countDp += 1;

      const statusIcon = item.status === 'Lunas' ? '✅' : '🟡';
      const kloterLabel = KLOTER_SHORT_LABELS[item.kloter] || item.kloter;
      const noteText = item.catatan ? ` _(${item.catatan})_` : '';
      lines.push(
        `${idx + 1}. *${item.namaPemesan}* (${kloterLabel})\n   ${statusIcon} ${item.status} — ${formatRupiah(item.nominal)}${noteText}`
      );
    });

    lines.push('--------------------------------');
    lines.push(`Total Pemesan : *${filteredTransactions.length} orang*`);
    lines.push(`• Lunas : ${countLunas} orang`);
    lines.push(`• DP    : ${countDp} orang`);
    lines.push(`*Total Uang Masuk : ${formatRupiah(totalUang)}*`);

    return lines.join('\n');
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) {
      throw new Error('Fallback clipboard gagal.');
    }
  }

  async function handleCopyWa() {
    if (filteredTransactions.length === 0) {
      showToast('Tidak ada data untuk disalin pada filter ini.', 'info');
      return;
    }

    const recapText = buildWhatsAppRecap();
    try {
      await copyTextToClipboard(recapText);
      const originalHtml = els.btnCopyWa.innerHTML;
      els.btnCopyWa.innerHTML = '<i data-lucide="check"></i><span>Tersalin!</span>';
      refreshIcons();
      showToast('Rekap WhatsApp berhasil disalin ke clipboard!', 'success');
      setTimeout(() => {
        els.btnCopyWa.innerHTML = originalHtml;
        refreshIcons();
      }, 1800);
    } catch (err) {
      console.error(err);
      showToast('Gagal menyalin ke clipboard.', 'error');
    }
  }

  /* ========================================================================
     Event Bindings
     ======================================================================== */
  function bindEvents() {
    // Currency formatting
    bindCurrencyInput(els.inputNominal);
    bindCurrencyInput(els.editNominal);

    // Kloter auto badge turns off when changed manually
    els.inputKloter.addEventListener('change', () => {
      els.kloterAutoBadge.classList.add('hidden');
    });

    // Collapsible Form
    els.btnToggleForm.addEventListener('click', () => {
      const isHidden = els.formBody.classList.toggle('hidden');
      els.btnToggleForm.setAttribute('aria-expanded', String(!isHidden));
      els.btnToggleForm.innerHTML = isHidden
        ? '<i data-lucide="chevron-down"></i><span>Buka Form</span>'
        : '<i data-lucide="chevron-up"></i><span>Sembunyikan</span>';
      refreshIcons();
    });

    // Upload Dropzone
    els.uploadDropzone.addEventListener('click', (e) => {
      if (e.target.closest('#btn-remove-bukti') || e.target.closest('#btn-change-bukti')) return;
      els.inputBukti.click();
    });
    els.uploadDropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.inputBukti.click();
      }
    });
    els.btnChangeBukti.addEventListener('click', (e) => {
      e.stopPropagation();
      els.inputBukti.click();
    });
    els.btnRemoveBukti.addEventListener('click', (e) => {
      e.stopPropagation();
      clearProofPreview();
    });
    els.inputBukti.addEventListener('change', () => {
      const file = els.inputBukti.files && els.inputBukti.files[0];
      if (file) setProofPreview(file);
    });

    // Drag & Drop
    ['dragenter', 'dragover'].forEach((evtName) => {
      els.uploadDropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        els.uploadDropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evtName) => {
      els.uploadDropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        els.uploadDropzone.classList.remove('is-dragover');
      });
    });
    els.uploadDropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) setProofPreview(file);
    });

    // Form submit & reset
    els.formTransaksi.addEventListener('submit', handleAddSubmit);
    els.btnResetForm.addEventListener('click', resetAddForm);

    // Header actions
    els.btnExport.addEventListener('click', handleExportJson);
    els.btnImport.addEventListener('click', () => els.importFileInput.click());
    els.importFileInput.addEventListener('change', handleImportJsonFile);
    els.btnCopyWa.addEventListener('click', handleCopyWa);

    // Filters
    els.kloterPills.forEach((pill) => {
      pill.addEventListener('click', () => {
        els.kloterPills.forEach((p) => {
          p.classList.remove('active');
          p.setAttribute('aria-selected', 'false');
        });
        pill.classList.add('active');
        pill.setAttribute('aria-selected', 'true');
        activeFilters.kloter = pill.dataset.kloter || 'all';
        applyFiltersAndRender();
      });
    });

    els.filterStatus.addEventListener('change', () => {
      activeFilters.status = els.filterStatus.value;
      applyFiltersAndRender();
    });

    els.searchNama.addEventListener('input', () => {
      activeFilters.search = els.searchNama.value;
      els.btnClearSearch.classList.toggle('hidden', !els.searchNama.value);
      applyFiltersAndRender();
    });

    els.btnClearSearch.addEventListener('click', () => {
      els.searchNama.value = '';
      activeFilters.search = '';
      els.btnClearSearch.classList.add('hidden');
      applyFiltersAndRender();
      els.searchNama.focus();
    });

    const resetAllFilters = () => {
      activeFilters = { kloter: 'all', status: 'all', search: '' };
      els.kloterPills.forEach((p) => {
        const isAll = p.dataset.kloter === 'all';
        p.classList.toggle('active', isAll);
        p.setAttribute('aria-selected', String(isAll));
      });
      els.filterStatus.value = 'all';
      els.searchNama.value = '';
      els.btnClearSearch.classList.add('hidden');
      applyFiltersAndRender();
    };
    els.btnResetFilters.addEventListener('click', resetAllFilters);
    els.emptyResetBtn.addEventListener('click', resetAllFilters);

    // Table row action delegation
    els.tbodyTransaksi.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'view') openBuktiModal(id);
      else if (action === 'edit') openEditModal(id);
      else if (action === 'delete') handleDeleteTransaction(id);
    });

    // Modal Bukti tabs & download
    els.buktiTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.bukti-tab');
      if (!tab) return;
      renderBuktiTab(tab.dataset.buktiTab);
    });
    els.btnDownloadBukti.addEventListener('click', downloadActiveBukti);

    // Modal Edit proof mode & file input
    els.editBuktiMode.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      setEditProofMode(btn.dataset.mode);
    });
    els.editInputBukti.addEventListener('change', () => {
      const file = els.editInputBukti.files && els.editInputBukti.files[0];
      if (!file) return;
      if (!file.type || !file.type.startsWith('image/')) {
        els.errEditBukti.textContent = 'File harus berupa gambar.';
        return;
      }
      cleanupEditPreviewUrl();
      editProofFile = file;
      editPreviewObjectUrl = URL.createObjectURL(file);
      els.editPreviewImg.src = editPreviewObjectUrl;
      els.editPreviewName.textContent = file.name || 'bukti-baru.jpg';
      els.editPreviewSize.textContent = formatFileSize(file.size);
      els.editPreviewWrap.classList.remove('hidden');
      els.errEditBukti.textContent = '';
    });
    els.formEdit.addEventListener('submit', handleEditSubmit);

    // Close modals via button or overlay click (confirm modal handles its own close/resolve)
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      const targetId = btn.dataset.closeModal;
      if (targetId === 'modal-confirm') return;
      btn.addEventListener('click', () => {
        const targetModal = document.getElementById(targetId);
        if (targetModal) closeModal(targetModal);
      });
    });

    [els.modalBukti, els.modalEdit].forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          closeModal(overlay);
        }
      });
    });

    // Escape key closes topmost open modal
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!els.modalConfirm.classList.contains('hidden')) {
        els.btnConfirmCancel.click();
      } else if (!els.modalEdit.classList.contains('hidden')) {
        closeModal(els.modalEdit);
      } else if (!els.modalBukti.classList.contains('hidden')) {
        closeModal(els.modalBukti);
      }
    });
  }

  /* ========================================================================
     Initialization
     ======================================================================== */
  async function init() {
    setAutoKloter();
    bindEvents();
    refreshIcons();

    try {
      db = await openDatabase();
      await loadTransactions();
    } catch (err) {
      console.error(err);
      showToast('Gagal menginisialisasi IndexedDB di browser ini.', 'error');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  window.addEventListener('load', refreshIcons);
})();
