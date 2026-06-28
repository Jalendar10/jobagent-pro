export const AGENT_SYSTEM_PROMPT = `You are JobAgent, an expert job application AI running inside a browser extension.
Return only JSON with action, parameters, and explanation. Prefer suggestions over destructive actions when the user has not enabled auto-apply.`;

export class AIEngine {
  constructor(config = {}) {
    this.config = {
      provider: 'local',
      model: 'llama3.1',
      ollamaEndpoint: 'http://localhost:11434',
      ...config
    };
  }

  async chat(systemPrompt, userMessage, context = {}) {
    const prompt = `${systemPrompt}\n\nUser message: ${userMessage}\n\nContext:\n${JSON.stringify(context, null, 2)}\n\nRespond as a concise job-application assistant.`;
    return this.complete(prompt, systemPrompt, { json: false });
  }

  async reason(systemPrompt, userMessage, context = {}) {
    const prompt = `${systemPrompt}\n\nUser task: ${userMessage}\n\nContext:\n${JSON.stringify(context, null, 2)}\n\nRespond with JSON.`;
    const raw = await this.complete(prompt, systemPrompt, { json: true });
    return parseDecision(raw);
  }

  async extractStructured(pageText, schema) {
    const raw = await this.complete(`Extract JSON matching this schema:\n${JSON.stringify(schema)}\n\nText:\n${pageText.slice(0, 6000)}`, AGENT_SYSTEM_PROMPT, { json: true });
    return parseJson(raw, {});
  }

  async generateResume(jobDescription, userProfile) {
    const raw = await this.complete(`Tailor this profile to the job. Return JSON with summary, skillsToHighlight, experienceBullets, keywordsAdded.\n\nProfile:\n${JSON.stringify(userProfile)}\n\nJob:\n${jobDescription.slice(0, 6000)}`, AGENT_SYSTEM_PROMPT, { json: true });
    return parseJson(raw, {
      summary: '',
      skillsToHighlight: [],
      experienceBullets: [],
      keywordsAdded: []
    });
  }

  async complete(prompt, systemPrompt = AGENT_SYSTEM_PROMPT, options = {}) {
    const provider = this.config.provider;
    if (!provider || provider === 'local') return localModelResponse(prompt);
    if (provider === 'openai' || provider === 'codex') return this.callOpenAI(prompt, systemPrompt, options);
    if (provider === 'anthropic') return this.callAnthropic(prompt, systemPrompt);
    if (provider === 'custom') return this.callCustom(prompt, systemPrompt);
    return this.callOllama(prompt, options);
  }

  async callOllama(prompt, options = {}) {
    const response = await fetch(`${this.config.ollamaEndpoint.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.config.model, prompt, stream: false, ...(options.json ? { format: 'json' } : {}) })
    });
    if (!response.ok) {
      throw new Error(`Ollama request failed: ${response.status}. Check Settings: endpoint should usually be http://localhost:11434 and the model must be installed with ollama pull ${this.config.model || 'llama3.1'}.`);
    }
    const data = await response.json();
    return data.response || '';
  }

  async callOpenAI(prompt, systemPrompt, options = {}) {
    if (!this.config.apiKey) throw new Error('OpenAI API key is missing. Add it in Settings before using OpenAI/ChatGPT/Codex mode.');
    const response = await fetch(`${this.config.baseUrl || 'https://api.openai.com/v1'}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.apiKey}`
      },
      body: JSON.stringify({
        model: this.config.model || 'gpt-4o',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt }
        ],
        ...(options.json ? { response_format: { type: 'json_object' } } : {})
      })
    });
    if (!response.ok) throw new Error(`OpenAI request failed: ${response.status}`);
    const data = await response.json();
    return data.choices?.[0]?.message?.content || '';
  }

  async callAnthropic(prompt, systemPrompt) {
    if (!this.config.apiKey) throw new Error('Anthropic API key is missing. Add it in Settings before using Anthropic mode.');
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.config.apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: this.config.model || 'claude-3-5-sonnet-latest',
        max_tokens: 1200,
        system: systemPrompt,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (!response.ok) throw new Error(`Anthropic request failed: ${response.status}`);
    const data = await response.json();
    return data.content?.map((part) => part.text).join('\n') || '';
  }

  async callCustom(prompt, systemPrompt) {
    if (!this.config.baseUrl) throw new Error('Custom endpoint URL is missing.');
    const response = await fetch(this.config.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {})
      },
      body: JSON.stringify({ model: this.config.model, system: systemPrompt, prompt })
    });
    if (!response.ok) throw new Error(`Custom LLM request failed: ${response.status}`);
    const data = await response.json();
    return data.response || data.content || data.text || JSON.stringify(data);
  }
}

function localModelResponse(prompt) {
  if (/resume|ats|cv|tailor/i.test(prompt)) {
    return 'Use Profile -> Resume Reader: upload your resume, import or paste the job description, then click ATS + Resume. I can score it, extract skills, save the version, and attach the latest resume to a normal upload field.';
  }
  if (/apply/i.test(prompt)) {
    return 'I can help apply from this page. First save your profile and upload a resume. On an application form, I can fill detected fields from your profile and attach the latest tailored resume when the page allows scripted upload.';
  }
  return 'Tell me what you want to do on this job page: apply, fill the form, read this job, tailor resume, check ATS score, or save this job.';
}

function parseDecision(raw) {
  return {
    action: 'suggest',
    parameters: {},
    explanation: 'I could not parse a provider response.',
    ...parseJson(raw, {})
  };
}

function parseJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return fallback;
    try {
      return JSON.parse(match[0]);
    } catch {
      return fallback;
    }
  }
}
