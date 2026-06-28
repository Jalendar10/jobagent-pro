(function () {
  class FormFiller {
    constructor(userProfile = {}) {
      this.profile = userProfile;
    }

    async fillForm(fields, jobContext = {}) {
      const results = [];
      for (const field of fields) {
        const element = document.querySelector(field.selector);
        if (!element) continue;
        const value = this.resolveValue(field, jobContext);
        if (!value || field.classification === 'resume_upload') continue;
        await this.simulateHumanInput(element, value);
        results.push({ selector: field.selector, classification: field.classification, filled: true });
      }
      return results;
    }

    resolveValue(field, jobContext = {}) {
      const profile = this.profile;
      const map = {
        first_name: profile.firstName,
        last_name: profile.lastName,
        email: profile.email,
        phone: profile.phone,
        linkedin_url: profile.linkedinUrl,
        github_url: profile.githubUrl,
        portfolio_url: profile.portfolioUrl,
        address: profile.address,
        city: profile.city,
        state: profile.state,
        zip: profile.zip,
        salary_expected: profile.desiredSalary,
        work_authorization: profile.workAuthorization,
        years_experience: profile.yearsExperience,
        education_level: profile.highestDegree,
        cover_letter: profile.coverLetter || buildCoverLetter(profile, jobContext)
      };
      return map[field.classification] || '';
    }

    async simulateHumanInput(element, value) {
      element.focus();
      if (element.tagName === 'SELECT') {
        selectClosestOption(element, value);
      } else {
        const setter = Object.getOwnPropertyDescriptor(element.constructor.prototype, 'value')?.set;
        setter ? setter.call(element, value) : (element.value = value);
      }
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(80 + Math.random() * 160);
    }
  }

  function selectClosestOption(select, value) {
    const normalized = String(value).toLowerCase();
    const option = [...select.options].find((item) => item.value.toLowerCase() === normalized || item.text.toLowerCase().includes(normalized));
    if (option) select.value = option.value;
  }

  function buildCoverLetter(profile, jobContext) {
    const name = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
    return `Dear Hiring Team,\n\nI am interested in the ${jobContext.title || 'open'} role${jobContext.company ? ` at ${jobContext.company}` : ''}. My background in ${profile.currentTitle || 'software and data work'} aligns well with the requirements described.\n\n${name || 'I'} would welcome the opportunity to discuss how my experience can contribute to your team.\n\nSincerely,\n${name}`;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  window.JobAgentFormFiller = FormFiller;
})();
