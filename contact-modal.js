/* Shared Contact Popup Modal (Terracotta Luxury) — matches index.html popup, zero forms */
(function () {
  if (window.__contactModalInit) return;
  window.__contactModalInit = true;

  function buildModal() {
    if (document.getElementById('contact-modal')) return document.getElementById('contact-modal');
    var wrap = document.createElement('div');
    wrap.id = 'contact-modal';
    wrap.className = 'gc-modal';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'gc-modal-title');
    wrap.innerHTML =
      '<div class="gc-overlay" data-gc-close></div>' +
      '<div class="gc-shell">' +
        '<button type="button" class="gc-close" data-gc-close aria-label="Đóng">&times;</button>' +
        '<div class="gc-core">' +
          '<h3 id="gc-modal-title" class="gc-title"><span class="gc-badge">Bắt đầu</span><br><span class="gc-subhead">kết nối trao đổi.</span></h3>' +
          '<div class="gc-actions">' +
            '<a class="gc-btn" href="https://mail.google.com/mail/?view=cm&amp;fs=1&amp;to=phongpdt.work@gmail.com&amp;su=Trao%20%C4%91%E1%BB%95i%20v%E1%BB%81%20d%E1%BB%8Bch%20v%E1%BB%A5%20%2F%20h%E1%BB%A3p%20t%C3%A1c%20Marketing" target="_blank" rel="noopener noreferrer">' +
              '<span class="gc-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg></span>' +
              '<span class="gc-text"><span class="gc-btn-title">Gửi Email Trực Tiếp</span><span class="gc-btn-sub">phongpdt.work@gmail.com</span></span>' +
              '<span class="gc-arrow" aria-hidden="true">&nearr;</span>' +
            '</a>' +
            '<a class="gc-btn" href="https://zalo.me/0705157813" target="_blank" rel="noopener noreferrer">' +
              '<span class="gc-icon gc-zalo">Z</span>' +
              '<span class="gc-text"><span class="gc-btn-title">Nhắn Zalo</span><span class="gc-btn-sub">0705.157.813</span></span>' +
              '<span class="gc-arrow" aria-hidden="true">&nearr;</span>' +
            '</a>' +
            '<a class="gc-btn" href="tel:0813467885">' +
              '<span class="gc-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg></span>' +
              '<span class="gc-text"><span class="gc-btn-title">Gọi Điện Thoại</span><span class="gc-btn-sub">0813.467.885</span></span>' +
              '<span class="gc-arrow" aria-hidden="true">&nearr;</span>' +
            '</a>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    return wrap;
  }

  function openModal() {
    var modal = buildModal();
    var mobileMenu = document.querySelector('.mobile-menu');
    var menuBtn = document.querySelector('.menu-button');
    if (mobileMenu && mobileMenu.classList.contains('is-open')) {
      mobileMenu.classList.remove('is-open');
      if (menuBtn) {
        menuBtn.setAttribute('aria-expanded', 'false');
        if (menuBtn.textContent.trim() === 'Đóng') menuBtn.textContent = 'Menu';
      }
    }
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('menu-open');
  }

  function closeModal() {
    var modal = document.getElementById('contact-modal');
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('menu-open');
  }

  function isContactTrigger(el) {
    if (!el || el.closest('#contact-modal')) return false;
    if (el.matches('.nav-cta-btn, .btn-open-contact-trigger')) return true;
    if (el.matches('.pkg-btn, .cta-btn')) {
      var href = el.getAttribute('href') || '';
      var txt = (el.textContent || '').toLowerCase();
      if (href.indexOf('zalo.me') !== -1 || txt.indexOf('liên hệ') !== -1) return true;
    }
    if (el.closest('.mobile-menu')) {
      var mtxt = (el.textContent || '').toLowerCase();
      if (mtxt.indexOf('liên hệ') !== -1) return true;
    }
    return false;
  }

  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-gc-close]')) {
      e.preventDefault();
      closeModal();
      return;
    }
    var trigger = e.target.closest('a, button');
    if (trigger && isContactTrigger(trigger)) {
      e.preventDefault();
      openModal();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeModal();
  });
})();
