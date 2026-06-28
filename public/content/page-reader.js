(function () {
  class PageReader {
    readCurrentPage() {
      const text = this.extractVisibleText();
      const jobDetails = this.extractJobDetails(text);
      return {
        url: window.location.href,
        title: document.title,
        text,
        cleanedText: cleanJobDescription(text),
        forms: this.detectForms(),
        fields: this.detectFormFields(),
        links: this.extractJobLinks(),
        jobDetails,
        loginForm: this.detectLoginForm(),
        paginationLinks: this.detectPagination()
      };
    }

    extractVisibleText() {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          const style = window.getComputedStyle(parent);
          if (style.display === 'none' || style.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
          if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName)) return NodeFilter.FILTER_REJECT;
          return node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      });
      const parts = [];
      while (walker.nextNode() && parts.join(' ').length < 12000) {
        parts.push(walker.currentNode.textContent.trim());
      }
      return parts.join('\n').replace(/\n{3,}/g, '\n\n');
    }

    detectForms() {
      return [...document.forms].map((form, index) => ({
        index,
        id: form.id,
        name: form.name,
        selector: selectorFor(form),
        action: form.action,
        method: form.method,
        fieldCount: form.querySelectorAll('input, textarea, select').length
      }));
    }

    detectFormFields() {
      return [...document.querySelectorAll('input, textarea, select')]
        .filter((field) => !['hidden', 'submit', 'button', 'reset'].includes((field.type || '').toLowerCase()))
        .map((field) => ({
          selector: selectorFor(field),
          id: field.id,
          name: field.name,
          type: field.type || field.tagName.toLowerCase(),
          tag: field.tagName.toLowerCase(),
          label: labelFor(field),
          placeholder: field.placeholder || '',
          required: field.required || field.getAttribute('aria-required') === 'true',
          value: field.type === 'password' ? '' : field.value,
          classification: classifyField(field)
        }));
    }

    extractJobLinks() {
      return [...document.querySelectorAll('a[href]')]
        .map((link) => ({ text: link.innerText.trim(), href: link.href, selector: selectorFor(link) }))
        .filter((link) => /job|career|apply|position|opening|role/i.test(`${link.text} ${link.href}`))
        .slice(0, 80);
    }

    extractJobDetails(pageText = this.extractVisibleText()) {
      const host = location.hostname;
      const title = pickText(['h1', '[data-test*="job-title"]', '.job-title', '.posting-headline h2']);
      const company = pickText(['[data-test*="company"]', '.company-name', '.posting-company', '.topcard__org-name-link']);
      const locationText = pickText(['[data-test*="location"]', '.job-location', '.posting-location', '.topcard__flavor--bullet']);
      const salary = [...document.body.innerText.matchAll(/\$[\d,.]+(?:\s?[-–]\s?\$?[\d,.]+)?(?:\s?(?:a year|per year|\/yr|hourly|\/hr))?/gi)][0]?.[0] || '';
      const apply = [...document.querySelectorAll('a, button')].find((node) => /apply|submit application/i.test(node.innerText || node.value || ''));
      const description = cleanJobDescription(pageText);
      return {
        title,
        company,
        location: locationText,
        salary,
        description,
        sections: extractJobSections(description),
        jobBoardSource: detectBoard(host),
        applyButtonSelector: apply ? selectorFor(apply) : ''
      };
    }

    detectLoginForm() {
      const emailField = document.querySelector('input[type="email"], input[name*="email" i], input[id*="email" i], input[name*="user" i]');
      const passwordField = document.querySelector('input[type="password"]');
      const submitButton = document.querySelector('button[type="submit"], input[type="submit"]');
      return {
        isLoginPage: Boolean(emailField && passwordField),
        emailField: emailField ? selectorFor(emailField) : '',
        passwordField: passwordField ? selectorFor(passwordField) : '',
        submitButton: submitButton ? selectorFor(submitButton) : ''
      };
    }

    detectPagination() {
      return [...document.querySelectorAll('a[href], button')]
        .filter((node) => /next|more|page \d+/i.test(node.innerText || node.getAttribute('aria-label') || ''))
        .map((node) => ({ text: node.innerText.trim() || node.getAttribute('aria-label'), selector: selectorFor(node), href: node.href || '' }))
        .slice(0, 20);
    }
  }

  function pickText(selectors) {
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      if (node?.innerText?.trim()) return node.innerText.trim();
    }
    return '';
  }

  function labelFor(field) {
    const explicit = field.id ? document.querySelector(`label[for="${CSS.escape(field.id)}"]`) : null;
    const wrapped = field.closest('label');
    const aria = field.getAttribute('aria-label') || field.getAttribute('aria-labelledby');
    return (explicit?.innerText || wrapped?.innerText || aria || '').trim();
  }

  function classifyField(field) {
    const text = `${field.name} ${field.id} ${field.placeholder} ${labelFor(field)} ${field.type}`.toLowerCase();
    const rules = [
      ['resume_upload', /resume|cv|upload|file/],
      ['cover_letter', /cover letter|motivation/],
      ['first_name', /first.*name|given/],
      ['last_name', /last.*name|family|surname/],
      ['email', /email/],
      ['phone', /phone|mobile|tel/],
      ['linkedin_url', /linkedin/],
      ['github_url', /github/],
      ['portfolio_url', /portfolio|website/],
      ['address', /address/],
      ['city', /\bcity\b/],
      ['state', /\bstate\b|province/],
      ['zip', /zip|postal/],
      ['salary_expected', /salary|compensation|pay/],
      ['work_authorization', /authorization|sponsorship|visa/],
      ['years_experience', /years.*experience|experience.*years/],
      ['education_level', /education|degree/]
    ];
    return rules.find(([, pattern]) => pattern.test(text))?.[0] || 'unknown';
  }

  function detectBoard(host) {
    if (host.includes('linkedin')) return 'LinkedIn';
    if (host.includes('indeed')) return 'Indeed';
    if (host.includes('greenhouse')) return 'Greenhouse';
    if (host.includes('lever.co')) return 'Lever';
    if (host.includes('workday')) return 'Workday';
    if (host.includes('icims')) return 'iCIMS';
    if (host.includes('taleo')) return 'Taleo';
    if (host.includes('bamboohr')) return 'BambooHR';
    if (host.includes('smartrecruiters')) return 'SmartRecruiters';
    if (host.includes('ashbyhq')) return 'Ashby';
    if (host.includes('adp')) return 'ADP';
    return 'Generic';
  }

  function cleanJobDescription(text = '') {
    const lines = text
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const unique = [];
    const seen = new Set();
    for (const line of lines) {
      const key = line.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(line);
    }
    const startIndex = firstIndex(unique, [
      /job description/i,
      /^description$/i,
      /about the (role|job|team|company)/i,
      /what you.?ll do/i,
      /what you will do/i,
      /responsibilities/i,
      /the role/i
    ]);
    const endIndex = firstIndex(unique, [
      /^apply now$/i,
      /^similar jobs/i,
      /^recommended jobs/i,
      /^share this job/i,
      /^job alerts/i,
      /^privacy/i,
      /^terms/i,
      /^cookie/i
    ], Math.max(startIndex, 0) + 1);
    const sliced = unique.slice(startIndex >= 0 ? startIndex : 0, endIndex > 0 ? endIndex : unique.length);
    return sliced
      .filter((line) => !isBoilerplate(line))
      .join('\n')
      .slice(0, 14000);
  }

  function extractJobSections(text = '') {
    const sectionNames = [
      'description',
      'about the role',
      'what you will do',
      "what you'll do",
      'what you will need',
      "what you'll need",
      'responsibilities',
      'requirements',
      'qualifications',
      'preferred qualifications',
      'skills',
      'benefits',
      'compensation'
    ];
    const sections = {};
    let current = 'description';
    for (const line of text.split('\n').map((item) => item.trim()).filter(Boolean)) {
      const heading = sectionNames.find((name) => normalizeHeading(line) === normalizeHeading(name));
      if (heading) {
        current = heading;
        sections[current] = sections[current] || [];
      } else {
        sections[current] = sections[current] || [];
        sections[current].push(line);
      }
    }
    return Object.fromEntries(Object.entries(sections).map(([key, value]) => [key, value.join('\n')]));
  }

  function firstIndex(lines, patterns, from = 0) {
    for (let index = from; index < lines.length; index += 1) {
      if (patterns.some((pattern) => pattern.test(lines[index]))) return index;
    }
    return -1;
  }

  function isBoilerplate(line) {
    return [
      /^apply$/i,
      /^save$/i,
      /^share$/i,
      /^follow/i,
      /^sign in/i,
      /^create alert/i,
      /^posted/i,
      /^see more/i,
      /^show less/i,
      /^equal opportunity/i,
      /^we are an equal opportunity/i,
      /^accommodation/i,
      /^privacy policy/i,
      /^terms of/i,
      /^cookie/i
    ].some((pattern) => pattern.test(line));
  }

  function normalizeHeading(value) {
    return value.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function selectorFor(element) {
    if (element.id) return `#${CSS.escape(element.id)}`;
    const testId = element.getAttribute('data-testid') || element.getAttribute('data-test');
    if (testId) return `[data-testid="${CSS.escape(testId)}"], [data-test="${CSS.escape(testId)}"]`;
    const path = [];
    let node = element;
    while (node && node.nodeType === Node.ELEMENT_NODE && path.length < 5) {
      let part = node.nodeName.toLowerCase();
      if (node.classList.length) part += `.${[...node.classList].slice(0, 2).map((item) => CSS.escape(item)).join('.')}`;
      const parent = node.parentElement;
      if (parent) {
        const index = [...parent.children].filter((child) => child.nodeName === node.nodeName).indexOf(node) + 1;
        part += `:nth-of-type(${index})`;
      }
      path.unshift(part);
      node = parent;
    }
    return path.join(' > ');
  }

  window.JobAgentPageReader = PageReader;
  window.JobAgentSelectorFor = selectorFor;
})();
