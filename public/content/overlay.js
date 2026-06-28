(function () {
  class PageOverlay {
    showIndicator(action, selector) {
      this.hide();
      const badge = document.createElement('div');
      badge.id = 'jobagent-overlay-badge';
      badge.textContent = `JobAgent: ${action}`;
      Object.assign(badge.style, {
        position: 'fixed',
        top: '16px',
        right: '16px',
        zIndex: 2147483647,
        padding: '10px 12px',
        borderRadius: '8px',
        background: '#153E3B',
        color: '#fff',
        font: '13px system-ui, sans-serif',
        boxShadow: '0 8px 30px rgba(0,0,0,.2)'
      });
      document.documentElement.appendChild(badge);
      if (selector) this.highlight(selector);
    }

    showProgress(current, total) {
      this.showIndicator(`Step ${current} of ${total}`);
    }

    highlight(selector) {
      const element = document.querySelector(selector);
      if (!element) return;
      element.dataset.jobagentPreviousOutline = element.style.outline;
      element.style.outline = '3px solid #2A9D8F';
      element.style.outlineOffset = '3px';
    }

    hide() {
      document.getElementById('jobagent-overlay-badge')?.remove();
      document.querySelectorAll('[data-jobagent-previous-outline]').forEach((node) => {
        node.style.outline = node.dataset.jobagentPreviousOutline || '';
        delete node.dataset.jobagentPreviousOutline;
      });
    }
  }

  window.JobAgentOverlay = PageOverlay;
})();
