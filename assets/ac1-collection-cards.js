import { CartAddEvent } from '@theme/events';
import { Component } from '@theme/component';
import { sectionRenderer } from '@theme/section-renderer';

const mobile = window.matchMedia('(max-width: 749px)');
let cartQueue = Promise.resolve();

class AC1CardPurchase extends Component {
  connectedCallback() {
    super.connectedCallback();
    this.bindControls();
  }

  updatedCallback() {
    super.updatedCallback();
    this.bindControls();
  }

  bindControls() {
    this.controller?.abort();
    this.controller = new AbortController();
    const { signal } = this.controller;
    queueMicrotask(() => {
      if (signal.aborted) return;
      this.trigger = this.querySelector('[data-open-sizes], [data-direct-add]');
      this.picker = this.querySelector('[popover]');
      this.status = this.querySelector('[data-purchase-status]');
      this.error = this.querySelector('[data-purchase-error]');
      this.label = this.trigger?.textContent.trim();
      if (this.busy && this.trigger) this.setBusy(true);
      this.addEventListener('click', this.onClick, { signal });
      this.addEventListener('submit', this.onSubmit, { signal });
      this.addEventListener('keydown', this.onKeyDown, { signal });
      this.picker?.addEventListener('toggle', () => {
        this.trigger.setAttribute('aria-expanded', String(this.picker.matches(':popover-open')));
      }, { signal });
      window.addEventListener('resize', this.position, { signal });
      window.addEventListener('scroll', this.position, { passive: true, signal });
      mobile.addEventListener('change', this.configurePhotos, { signal });
      customElements.whenDefined('slideshow-component').then(() => {
        if (!signal.aborted) this.configurePhotos();
      });
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.controller?.abort();
    clearTimeout(this.confirmationTimer);
  }

  configurePhotos = () => {
    const slideshow = this.closest('product-card')?.querySelector('.card-gallery slideshow-component');
    const template = this.querySelector('[data-photo-chevron]');
    if (!slideshow || !template) return;
    if (!slideshow.hasAttribute('data-ac1-infinite')) slideshow.dataset.ac1Infinite = String(slideshow.hasAttribute('infinite'));
    slideshow.classList.add('ac1-mobile-photos');
    slideshow.toggleAttribute('infinite', !mobile.matches && slideshow.dataset.ac1Infinite === 'true');
    for (const direction of ['previous', 'next']) {
      const button = slideshow.querySelector(`[ref="${direction}"]`);
      if (!button) continue;
      button.type = 'button';
      button.setAttribute('aria-label', this.dataset[`${direction}Photo`]);
      if (!button.querySelector('.ac1-photo-chevron')) {
        const icon = document.createElement('span');
        icon.className = 'svg-wrapper ac1-photo-chevron';
        icon.setAttribute('aria-hidden', 'true');
        icon.append(template.content.cloneNode(true));
        button.append(icon);
      }
    }
    slideshow.current = slideshow.current;
  };

  onClick = event => {
    event.stopPropagation();
    if (event.target.closest('[data-open-sizes]')) {
      event.preventDefault();
      if (this.picker.matches(':popover-open')) this.close();
      else {
        this.error.hidden = true;
        this.picker.showPopover();
        this.position(true);
        this.picker.querySelector('button[type="submit"]:not(:disabled)')?.focus({ preventScroll: true });
      }
    } else if (event.target.closest('[data-close-sizes]')) {
      event.preventDefault();
      this.close();
    }
  };

  position = (allowScroll = false) => {
    if (!this.picker?.matches(':popover-open')) return;
    let rect = this.trigger.getBoundingClientRect();
    this.picker.style.width = `${Math.min(rect.width, innerWidth - 16)}px`;
    const height = this.picker.getBoundingClientRect().height;
    if (allowScroll === true && rect.top < height + 16 && scrollY > 0) {
      window.scrollBy({ top: rect.top - height - 16, behavior: 'instant' });
      rect = this.trigger.getBoundingClientRect();
    }
    this.picker.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - this.picker.offsetWidth - 8))}px`;
    this.picker.style.top = `${Math.max(8, rect.top - height - 8)}px`;
  };

  close() {
    if (this.picker) {
      if (this.picker.matches(':popover-open')) this.picker.hidePopover();
      this.trigger.setAttribute('aria-expanded', 'false');
    }
    this.trigger.focus({ preventScroll: true });
  }

  onKeyDown = event => {
    if (!this.picker?.matches(':popover-open')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    } else if (event.key === 'Tab') {
      const controls = [...this.picker.querySelectorAll('button:not(:disabled)')];
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };

  onSubmit = event => {
    event.preventDefault();
    event.stopPropagation();
    const size = event.submitter;
    if (this.busy || !size || size.dataset.available !== 'true') return;
    const quantity = Number(size.dataset.quantity) || 1;
    const variantId = Number(size.value);
    this.setBusy(true);
    this.error.hidden = true;
    clearTimeout(this.confirmationTimer);
    cartQueue = cartQueue.then(() => this.addVariant(variantId, quantity));
  };

  setBusy(busy) {
    this.busy = busy;
    this.trigger.disabled = busy;
    this.trigger.textContent = busy ? this.dataset.adding : this.label;
    this.picker?.setAttribute('aria-busy', String(busy));
    this.querySelectorAll('button[type="submit"]').forEach(button => {
      button.disabled = busy || button.dataset.available !== 'true';
    });
  }

  // Shopify bot protection can answer a background cart request with a verification page (status 429 or 403, not JSON).
  // The cart did not receive that request, so the item is not in the cart.
  isBlocked(response) {
    const type = response.headers.get('content-type') || '';
    return (response.status === 429 || response.status === 403) && !type.includes('json');
  }

  // A full page load can complete the verification. Shopify then adds the item and opens the cart page.
  addWithPageLoad(id, quantity) {
    const url = new URL(`${window.Shopify.routes.root}cart/add`, location.origin);
    url.searchParams.set('id', String(id));
    url.searchParams.set('quantity', String(quantity));
    window.addEventListener('pageshow', event => {
      if (event.persisted) this.setBusy(false);
    }, { once: true });
    location.assign(url);
  }

  async addVariant(id, quantity) {
    try {
      const sections = [...new Set([...document.querySelectorAll('cart-items-component[data-section-id]')].map(el => el.dataset.sectionId))].slice(0, 5);
      const response = await fetch(`${window.Shopify.routes.root}cart/add.js`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ items: [{ id, quantity }], sections, sections_url: location.pathname + location.search }),
      });
      if (this.isBlocked(response)) {
        this.addWithPageLoad(id, quantity);
        return;
      }
      const result = await response.json();
      if (!response.ok || result.status) {
        throw Object.assign(new Error('Cart rejected the item'), {
          userMessage: typeof result.description === 'string' ? result.description : this.dataset.error,
        });
      }
      this.setBusy(false);
      if (this.isConnected) {
        this.close();
        this.trigger.textContent = this.dataset.added;
        this.status.textContent = this.dataset.added;
        this.confirmationTimer = setTimeout(() => { this.trigger.textContent = this.label; }, 1600);
      }
      const target = this.isConnected ? this : document;
      target.dispatchEvent(new CartAddEvent(result, this.id, {
        source: 'product-form-component',
        productId: this.dataset.productId,
        itemCount: quantity,
        sections: result.sections,
      }));
    } catch (error) {
      this.setBusy(false);
      this.error.textContent = error.userMessage || this.dataset.error;
      this.error.hidden = false;
      this.position();
    }
  }
}

if (!customElements.get('ac1-card-purchase')) customElements.define('ac1-card-purchase', AC1CardPurchase);

window.addEventListener('popstate', () => {
  document.querySelectorAll('results-list[section-id]').forEach(results => {
    sectionRenderer.renderSection(results.getAttribute('section-id'), { cache: false }).catch(() => location.reload());
  });
});
