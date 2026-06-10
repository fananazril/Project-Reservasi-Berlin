// ============================================
// BERLIN POOL & BISTRO — Main JS
// ============================================

document.addEventListener('DOMContentLoaded', () => {

  // ---- NAVBAR SCROLL ----
  const navbar = document.getElementById('navbar');
  window.addEventListener('scroll', () => {
    navbar.classList.toggle('scrolled', window.scrollY > 40);
  });

  // ---- PAGE NAVIGATION ----
  const pages = document.querySelectorAll('.page');
  const navLinks = document.querySelectorAll('.nav-link[data-page]');
  const mobileLinks = document.querySelectorAll('.mobile-link[data-page]');
  const mobileMenu = document.getElementById('mobileMenu');
  const hamburger = document.getElementById('hamburger');

  function showPage(pageId) {
    pages.forEach(p => {
      p.classList.toggle('hidden', p.id !== pageId);
    });
    navLinks.forEach(l => {
      l.classList.toggle('active', l.dataset.page === pageId);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Reload Instagram embeds when journey page shown
    if (pageId === 'journey' && window.instgrm) {
      setTimeout(() => instgrm.Embeds.process(), 300);
    }
  }

  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const page = link.dataset.page;
      if (page) {
        showPage(page);
        closeMobileMenu();
      }
    });
  });

  mobileLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const page = link.dataset.page;
      if (page) {
        showPage(page);
        closeMobileMenu();
      }
    });
  });

  // Any btn-primary with data-page
  document.querySelectorAll('[data-page]').forEach(el => {
    el.addEventListener('click', (e) => {
      const page = el.dataset.page;
      if (page && el.tagName === 'A') {
        e.preventDefault();
        showPage(page);
      }
    });
  });

  // ---- HAMBURGER ----
  function closeMobileMenu() {
    mobileMenu.classList.remove('open');
    hamburger.classList.remove('open');
  }

  hamburger.addEventListener('click', () => {
    const isOpen = mobileMenu.classList.toggle('open');
    hamburger.classList.toggle('open', isOpen);
  });

  // ---- SCROLL ANCHOR (#contact) ----
  document.querySelectorAll('a[href="#contact"]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const contact = document.getElementById('contact');
      if (contact) {
        contact.scrollIntoView({ behavior: 'smooth' });
      }
    });
  });

  // ---- SCROLL REVEAL ----
  const revealEls = document.querySelectorAll(
    '.zone-card, .menu-card, .facility-card, .support-card, .journey-card, .contact-item, .stat-item'
  );

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.style.animation = 'fadeUp 0.6s ease both';
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1, rootMargin: '0px 0px -50px 0px' });

  revealEls.forEach(el => {
    el.style.opacity = '0';
    observer.observe(el);
  });

  // ---- STAGGER ANIMATION ON GRID ----
  document.querySelectorAll('.zones-grid, .menu-grid, .facility-grid, .support-grid, .journey-grid').forEach(grid => {
    const gridObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const children = entry.target.querySelectorAll(':scope > *');
          children.forEach((child, i) => {
            child.style.animationDelay = `${i * 0.08}s`;
          });
          gridObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.05 });
    gridObserver.observe(grid);
  });

  // ---- HIDE INSTAGRAM EMBED if blocked, show fallback ----
  setTimeout(() => {
    document.querySelectorAll('.video-wrapper').forEach(wrapper => {
      const embed = wrapper.querySelector('.instagram-media');
      const fallback = wrapper.querySelector('.video-fallback');
      // Check if embed rendered (Instagram adds iframe)
      const hasIframe = wrapper.querySelector('iframe');
      if (!hasIframe && fallback) {
        if (embed) embed.style.display = 'none';
        fallback.style.display = 'flex';
      } else if (hasIframe && fallback) {
        fallback.style.display = 'none';
      }
    });
  }, 3000);

});