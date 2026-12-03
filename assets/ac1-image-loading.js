const imageSelector = 'img[data-ac1-src]';
const observedCards = new WeakSet();

function loadImage(image) {
  const source = image.dataset.ac1Src;
  if (!source) return;
  image.loading = 'eager';
  image.decoding = 'async';
  const sourceSet = image.dataset.ac1Srcset;
  delete image.dataset.ac1Src;
  delete image.dataset.ac1Srcset;
  if (sourceSet) image.srcset = sourceSet;
  image.src = source;
  imageObserver?.unobserve(image);
}

export function loadImages(container) {
  container?.querySelectorAll(imageSelector).forEach(loadImage);
}

const imageObserver = 'IntersectionObserver' in window
  ? new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) loadImage(entry.target);
      }
    }, { rootMargin: '300px 0px', threshold: 0.01 })
  : null;

const cardObserver = 'ResizeObserver' in window
  ? new ResizeObserver(entries => {
      for (const entry of entries) {
        const width = Math.ceil(entry.contentRect.width);
        if (!width) continue;
        for (const image of entry.target.querySelectorAll('img.product-media__image')) {
          const sizes = `${width}px`;
          if (image.sizes !== sizes) image.sizes = sizes;
        }
      }
    })
  : null;

function elements(root, selector) {
  return [...(root.matches?.(selector) ? [root] : []), ...root.querySelectorAll(selector)];
}

function observe(root) {
  for (const image of elements(root, imageSelector)) {
    if (imageObserver) imageObserver.observe(image);
    else loadImage(image);
  }
  for (const card of elements(root, '.card-gallery')) {
    if (observedCards.has(card)) continue;
    observedCards.add(card);
    cardObserver?.observe(card);
  }
}

function unobserve(root) {
  for (const image of elements(root, imageSelector)) imageObserver?.unobserve(image);
  for (const card of elements(root, '.card-gallery')) {
    cardObserver?.unobserve(card);
    observedCards.delete(card);
  }
}

function prepareAdjacentImages(event) {
  if (!(event.target instanceof Element)) return;
  const slideshow = event.target.closest('slideshow-component');
  const slides = slideshow?.slides;
  if (!slides?.length) return;
  const current = slideshow.current || 0;
  for (const index of [current - 1, current, current + 1]) loadImages(slides[index]);
}

function start() {
  observe(document);
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.target.hasAttribute('data-ac1-src')) observe(record.target);
        continue;
      }
      for (const node of record.removedNodes) {
        if (node instanceof Element && !node.isConnected) unobserve(node);
      }
      for (const node of record.addedNodes) {
        if (node instanceof Element) observe(node);
      }
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ac1-src'] });
  document.addEventListener('pointerdown', prepareAdjacentImages, { passive: true, capture: true });
  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'mouse') prepareAdjacentImages(event);
  }, { passive: true });
  document.addEventListener('focusin', prepareAdjacentImages);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
