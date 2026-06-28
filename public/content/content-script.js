(function () {
  const reader = new window.JobAgentPageReader();
  const navigator = new window.JobAgentNavigator();
  const overlay = new window.JobAgentOverlay();

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleMessage(message).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  });

  async function handleMessage(message) {
    if (message.type === 'JOBAGENT_READ_PAGE') return reader.readCurrentPage();
    if (message.type !== 'JOBAGENT_EXECUTE_ACTION') return { ok: false, error: 'Unknown content message' };
    const { action, parameters = {} } = message;
    overlay.showIndicator(action, parameters.selector);
    try {
      if (action === 'click') return navigator.click(parameters);
      if (action === 'scroll') return navigator.scroll(parameters);
      if (action === 'wait') return navigator.wait(parameters);
      if (action === 'fill_field') return fillField(parameters);
      if (action === 'fill_form') return fillForm(parameters);
      if (action === 'upload_file') return uploadFile(parameters);
      if (action === 'submit_form') return submitForm(parameters);
      if (action === 'extract') return reader.readCurrentPage();
      return { ok: false, error: `Unsupported action: ${action}` };
    } finally {
      setTimeout(() => overlay.hide(), 900);
    }
  }

  async function fillField({ selector, value }) {
    const element = document.querySelector(selector);
    if (!element) return { ok: false, error: 'Field not found' };
    const filler = new window.JobAgentFormFiller({});
    await filler.simulateHumanInput(element, value);
    return { ok: true };
  }

  async function fillForm({ profile = {}, jobContext = {} }) {
    const page = reader.readCurrentPage();
    const filler = new window.JobAgentFormFiller(profile);
    const fields = await filler.fillForm(page.fields, jobContext || page.jobDetails);
    return { ok: true, fields };
  }

  async function submitForm({ selector }) {
    const target = selector ? document.querySelector(selector) : document.querySelector('button[type="submit"], input[type="submit"]');
    if (!target) return { ok: false, error: 'Submit button not found' };
    target.click();
    return { ok: true };
  }

  async function uploadFile({ selector, filename = 'tailored_resume.txt', content = '' }) {
    const input = selector
      ? document.querySelector(selector)
      : [...document.querySelectorAll('input[type="file"]')].find((node) => /resume|cv|upload/i.test(`${node.name} ${node.id} ${node.accept}`)) || document.querySelector('input[type="file"]');
    if (!input) return { ok: false, error: 'Resume upload field not found' };
    const file = new File([content], filename, { type: 'text/plain' });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, filename };
  }
})();
