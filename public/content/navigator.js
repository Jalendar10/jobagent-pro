(function () {
  class PageNavigator {
    async click({ selector, text }) {
      const element = selector ? document.querySelector(selector) : findByText(text);
      if (!element) return { ok: false, error: 'Element not found' };
      element.scrollIntoView({ block: 'center', behavior: 'smooth' });
      await sleep(120);
      element.click();
      return { ok: true };
    }

    async scroll({ direction = 'down', amount = 700 }) {
      window.scrollBy({ top: direction === 'up' ? -amount : amount, behavior: 'smooth' });
      await sleep(250);
      return { ok: true };
    }

    async wait({ ms = 1000, selector }) {
      const started = Date.now();
      while (selector && Date.now() - started < ms) {
        if (document.querySelector(selector)) return { ok: true };
        await sleep(100);
      }
      await sleep(selector ? 0 : ms);
      return { ok: true, found: selector ? Boolean(document.querySelector(selector)) : undefined };
    }
  }

  function findByText(text = '') {
    const target = text.trim().toLowerCase();
    return [...document.querySelectorAll('a, button, input[type="button"], input[type="submit"]')]
      .find((node) => (node.innerText || node.value || '').trim().toLowerCase().includes(target));
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  window.JobAgentNavigator = PageNavigator;
})();
