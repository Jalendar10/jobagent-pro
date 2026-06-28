import { AIEngine, AGENT_SYSTEM_PROMPT } from './ai-engine.js';
import { SessionManager } from './session-manager.js';
import { appendJobLog, downloadCsvLog, listJobLogs } from './excel-logger.js';

const sessions = new SessionManager();
const runningTasks = new Map();

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

chrome.action.onClicked.addListener(async (tab) => {
  await openSidePanel(tab);
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab) await sessions.restoreSession(tabId, tab);
  chrome.runtime.sendMessage({ type: 'ACTIVE_TAB_CHANGED', tabId }).catch(() => {});
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') {
    await sessions.restoreSession(tabId, tab);
    chrome.runtime.sendMessage({ type: 'SESSION_UPDATED', tabId }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  routeMessage(message, sender).then(sendResponse).catch((error) => {
    console.error(error);
    sendResponse({ ok: false, error: error.message });
  });
  return true;
});

async function routeMessage(message, sender) {
  switch (message.type) {
    case 'OPEN_SIDEBAR':
      return openSidePanel(message.tab || sender.tab);
    case 'GET_BOOTSTRAP':
      return getBootstrap();
    case 'RUN_AGENT_TASK':
      return handleChatCommand(message.tabId, message.goal);
    case 'PAUSE_AGENT':
      runningTasks.set(message.tabId, { paused: true });
      return { ok: true, session: await sessions.setStatus(message.tabId, 'paused') };
    case 'READ_PAGE':
      return readPage(message.tabId);
    case 'EXECUTE_ACTION':
      return executeAction(message.tabId, message.action, message.parameters || {});
    case 'SAVE_JOB':
      return { ok: true, job: await appendJobLog(message.job) };
    case 'LIST_JOBS':
      return { ok: true, jobs: await listJobLogs() };
    case 'DOWNLOAD_EXCEL':
      await downloadCsvLog();
      return { ok: true };
    case 'GET_SESSIONS':
      return { ok: true, sessions: await sessions.listSessions() };
    case 'TEST_AI_CONNECTION':
      return testAiConnection(message.config);
    case 'LIST_AI_MODELS':
      return listAiModels(message.config);
    case 'GENERATE_RESUME_AI':
      return generateResumeWithAi(message.payload);
    default:
      return { ok: false, error: `Unknown message type: ${message.type}` };
  }
}

async function openSidePanel(tab) {
  const tabId = tab?.id;
  if (!tabId) return { ok: false, error: 'No active tab' };
  await chrome.sidePanel.setOptions({ tabId, path: 'sidebar/sidebar.html', enabled: true });
  await chrome.sidePanel.open({ tabId });
  await sessions.restoreSession(tabId, tab);
  return { ok: true };
}

async function getBootstrap() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  const session = active ? await sessions.restoreSession(active.id, active) : null;
  return { ok: true, activeTab: active, activeSession: session, sessions: await sessions.listSessions(), jobs: await listJobLogs() };
}

async function handleChatCommand(tabId, goal) {
  if (!tabId || !goal?.trim()) return { ok: false, error: 'Missing tab or message' };
  runningTasks.set(tabId, { paused: false });
  let session = await sessions.restoreSession(tabId);
  session.status = 'running';
  session.currentTask = { id: crypto.randomUUID(), goal, startedAt: Date.now() };
  session.taskQueue = [{ id: session.currentTask.id, label: goal, status: 'running' }];
  session.chatLog.push({ id: crypto.randomUUID(), role: 'user', text: goal, timestamp: Date.now() });
  await sessions.persistSession(session);
  notifySession(tabId);

  try {
    const response = await buildChatResponse(tabId, goal);
    session = await sessions.restoreSession(tabId);
    session.chatLog.push({ id: crypto.randomUUID(), role: 'agent', text: response, timestamp: Date.now() });
    session.status = 'idle';
    session.currentTask = null;
    session.taskQueue = [];
    await sessions.persistSession(session);
    notifySession(tabId);
    return { ok: true, session };
  } catch (error) {
    session = await sessions.restoreSession(tabId);
    session.chatLog.push({ id: crypto.randomUUID(), role: 'agent', text: `I could not finish that: ${error.message}`, timestamp: Date.now() });
    session.status = 'idle';
    session.currentTask = null;
    session.taskQueue = [];
    await sessions.persistSession(session);
    notifySession(tabId);
    return { ok: false, error: error.message, session };
  }
}

async function buildChatResponse(tabId, goal) {
  const lower = goal.toLowerCase();
  const pageState = await readPage(tabId).catch((error) => ({ ok: false, error: error.message, page: null }));
  const profile = await loadProfile();
  const page = pageState.page;
  const fields = page?.fields || [];
  const latestResume = profile.latestGeneratedResume || profile.resumeText || '';

  if (/\b(apply|fill|autofill)\b/.test(lower)) {
    if (!pageState.ok) return `${pageState.error} Open the job application page and try again.`;
    if (!profile.firstName || !profile.lastName) return 'Before applying, open Profile and save your name, email, phone, links, and upload your current resume.';
    if (fields.length) {
      const fillResult = await executeAction(tabId, 'fill_form', { profile, jobContext: page.jobDetails || {} }).catch((error) => ({ ok: false, error: error.message }));
      const uploadFields = fields.filter((field) => field.classification === 'resume_upload' || field.type === 'file');
      let uploadText = '';
      if (latestResume && uploadFields.length) {
        const upload = await executeAction(tabId, 'upload_file', {
          selector: uploadFields[0].selector,
          filename: profile.latestResumeFilename || 'tailored_resume.txt',
          content: latestResume
        }).catch((error) => ({ ok: false, error: error.message }));
        uploadText = upload.ok ? ' I also attached the latest saved resume.' : ` Resume upload needs manual review: ${upload.error || 'page blocked scripted upload'}.`;
      }
      return fillResult.ok
        ? `I filled ${fillResult.result?.fields?.length || 0} detected profile fields on this page.${uploadText} Review required fields before submitting.`
        : `I found the form but could not fill it: ${fillResult.error}`;
    }
    return 'I do not see an application form on this page yet. Open the job application form, then type “apply” again.';
  }

  if (/\b(resume|ats|cv|tailor)\b/.test(lower)) {
    if (!profile.resumeText?.trim()) {
      return 'Upload your current resume once in Profile. After that, open any job URL and type “check ATS score” or “create resume”; I will read the page automatically.';
    }
    if (!pageState.ok) return `${pageState.error} Open a normal job URL and type “check ATS score” again.`;
    const jobDescription = getCleanJobDescription(page);
    if (jobDescription.trim().length < 200) {
      return 'I could not find enough job description text on this page. Open the full job details page and try again.';
    }
    const analysis = scoreResumeForJob(profile.resumeText, jobDescription, profile.skills || []);
    const { tailored, source } = await createTailoredResume(profile, profile.resumeText, jobDescription, analysis);
    const version = {
      id: crypto.randomUUID(),
      filename: `tailored_resume_${new Date().toISOString().slice(0, 10)}.txt`,
      createdAt: new Date().toISOString(),
      atsScore: analysis.score,
      missingKeywords: analysis.missingKeywords,
      source,
      jobTitle: page?.jobDetails?.title || '',
      company: page?.jobDetails?.company || '',
      jobUrl: page?.url || '',
      content: tailored
    };
    const nextProfile = {
      ...profile,
      skills: mergeUnique(profile.skills || [], analysis.matchedSkills),
      latestAtsResult: analysis,
      latestGeneratedResume: tailored,
      latestResumeFilename: version.filename,
      latestJobUrl: page?.url || '',
      resumeVersions: [...(profile.resumeVersions || []), version]
    };
    await chrome.storage.local.set({ jobagent_profile: nextProfile });
    await downloadText(version.filename, tailored);
    return [
      `ATS Score: ${analysis.score}%`,
      page?.jobDetails?.title ? `Role: ${page.jobDetails.title}` : '',
      page?.jobDetails?.company ? `Company: ${page.jobDetails.company}` : '',
      page?.jobDetails?.sections ? `Read cleaned sections: ${Object.keys(page.jobDetails.sections).slice(0, 6).join(', ')}` : 'Read cleaned job description from the page.',
      `Created a tailored resume with ${source} and saved it as the latest resume.`,
      `Matched: ${analysis.matchedKeywords.slice(0, 10).join(', ') || 'none'}`,
      `Missing: ${analysis.missingKeywords.slice(0, 10).join(', ') || 'none'}`,
      analysis.recruiterSummary
    ].filter(Boolean).join('\n');
  }

  if (/\b(read|summary|summarize|job)\b/.test(lower) && page) {
    const details = page.jobDetails || {};
    return [
      details.title ? `Role: ${details.title}` : 'I read the current page.',
      details.company ? `Company: ${details.company}` : '',
      details.location ? `Location: ${details.location}` : '',
      details.salary ? `Salary: ${details.salary}` : '',
      `Detected ${fields.length} form fields and ${page.links?.length || 0} job/apply links.`
    ].filter(Boolean).join('\n');
  }

  const config = await loadAiConfig();
  if (config.provider && config.provider !== 'local') {
    const aiEngine = new AIEngine(config);
    try {
      return await aiEngine.chat('You are JobAgent Pro, a concise chat assistant for job search, ATS resume tailoring, and browser form automation.', goal, {
        currentURL: page?.url,
        pageTitle: page?.title,
        jobDetails: page?.jobDetails,
        cleanedJobDescription: getCleanJobDescription(page),
        formFields: fields,
        hasProfile: Boolean(profile.firstName && profile.lastName),
        hasResume: Boolean(profile.resumeText || profile.latestGeneratedResume)
      });
    } catch (error) {
      return `${error.message}\n\nI can still work in Local Built-in mode. For resume work, go to Profile -> Resume Reader. For applying, save your profile and type “apply” on an application form.`;
    }
  }

  const local = new AIEngine({ provider: 'local' });
  return local.chat('', goal, { pageTitle: page?.title, fields });
}

async function readPage(tabId) {
  await ensureContentScripts(tabId);
  const page = await chrome.tabs.sendMessage(tabId, { type: 'JOBAGENT_READ_PAGE' });
  return { ok: true, page };
}

async function executeAction(tabId, action, parameters) {
  if (action === 'navigate') {
    await chrome.tabs.update(tabId, { url: parameters.url });
    return { ok: true };
  }
  await ensureContentScripts(tabId);
  const result = await chrome.tabs.sendMessage(tabId, { type: 'JOBAGENT_EXECUTE_ACTION', action, parameters });
  return { ok: true, result };
}

async function loadAiConfig() {
  const { jobagent_settings: settings = {} } = await chrome.storage.local.get('jobagent_settings');
  return settings.llm || {};
}

async function loadProfile() {
  const { jobagent_profile: profile = {} } = await chrome.storage.local.get('jobagent_profile');
  return profile;
}

async function testAiConnection(config = {}) {
  const aiEngine = new AIEngine(config);
  const response = await aiEngine.chat('Reply with one short sentence confirming the model is reachable.', 'Test connection', {});
  return { ok: true, response };
}

async function listAiModels(config = {}) {
  const provider = config.provider || 'local';
  if (provider === 'local') {
    return { ok: true, models: ['local-built-in'] };
  }
  if (provider === 'ollama') {
    const endpoint = (config.ollamaEndpoint || 'http://localhost:11434').replace(/\/$/, '');
    const response = await fetch(`${endpoint}/api/tags`);
    if (!response.ok) throw new Error(`Could not load Ollama models: ${response.status}`);
    const data = await response.json();
    const models = (data.models || []).map((model) => model.name || model.model).filter(Boolean);
    return { ok: true, models };
  }
  if (provider === 'openai' || provider === 'codex') {
    if (!config.apiKey) throw new Error('Add an OpenAI API key before loading models.');
    const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    const response = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${config.apiKey}` }
    });
    if (!response.ok) throw new Error(`Could not load OpenAI models: ${response.status}`);
    const data = await response.json();
    const models = (data.data || [])
      .map((model) => model.id)
      .filter((id) => /gpt|o\d|chatgpt|codex/i.test(id))
      .sort();
    return { ok: true, models };
  }
  if (provider === 'anthropic') {
    return {
      ok: true,
      models: [
        'claude-3-5-sonnet-latest',
        'claude-3-5-haiku-latest',
        'claude-3-opus-latest'
      ]
    };
  }
  if (provider === 'custom') {
    if (!config.baseUrl) throw new Error('Add a custom endpoint before loading models.');
    const baseUrl = config.baseUrl.replace(/\/$/, '');
    const response = await fetch(baseUrl.endsWith('/models') ? baseUrl : `${baseUrl}/models`, {
      headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}
    });
    if (!response.ok) throw new Error(`Could not load custom models: ${response.status}`);
    const data = await response.json();
    const models = (data.data || data.models || [])
      .map((model) => typeof model === 'string' ? model : model.id || model.name || model.model)
      .filter(Boolean);
    return { ok: true, models };
  }
  return { ok: true, models: [providerDefaultModel(provider)] };
}

async function generateResumeWithAi(payload = {}) {
  const config = await loadAiConfig();
  if (!config.provider || config.provider === 'local') {
    return { ok: false, error: 'AI resume generation is set to Local built-in mode.' };
  }
  const aiEngine = new AIEngine(config);
  const response = await aiEngine.chat(
    `You are an ATS resume writer, HR reviewer, and technical recruiter.
Create a tailored resume draft from the candidate resume and job description.
Keep it truthful. Do not invent employers, degrees, dates, or metrics.
Use ATS-friendly section headings, keyword alignment, and concise bullet points.
Return plain text only.`,
    `Candidate profile:\n${JSON.stringify(payload.profile || {}, null, 2)}

Current resume:
${(payload.resumeText || '').slice(0, 12000)}

Job description:
${(payload.jobDescription || '').slice(0, 8000)}

ATS analysis:
${JSON.stringify(payload.analysis || {}, null, 2)}`,
    {}
  );
  return { ok: true, content: response };
}

async function createTailoredResume(profile, resumeText, jobDescription, analysis) {
  const config = await loadAiConfig();
  let tailored = buildTailoredResume(profile, resumeText, jobDescription, analysis);
  let source = 'local built-in';
  if (config.provider && config.provider !== 'local') {
    try {
      const ai = await generateResumeWithAi({ profile, resumeText, jobDescription, analysis });
      if (ai.ok && ai.content?.trim()) {
        tailored = ai.content.trim();
        source = `${config.provider} model`;
      }
    } catch {
      source = 'local built-in fallback';
    }
  }
  return { tailored, source };
}

function getCleanJobDescription(page = {}) {
  return [
    page.jobDetails?.title ? `Role: ${page.jobDetails.title}` : '',
    page.jobDetails?.company ? `Company: ${page.jobDetails.company}` : '',
    page.jobDetails?.location ? `Location: ${page.jobDetails.location}` : '',
    page.jobDetails?.salary ? `Salary: ${page.jobDetails.salary}` : '',
    page.jobDetails?.description || page.cleanedText || page.text || ''
  ].filter(Boolean).join('\n');
}

function scoreResumeForJob(resumeText, jobDescription, skills) {
  const jobKeywords = importantKeywords(jobDescription);
  const resume = `${resumeText} ${(skills || []).join(' ')}`.toLowerCase();
  const matchedKeywords = jobKeywords.filter((keyword) => resume.includes(keyword.toLowerCase()));
  const missingKeywords = jobKeywords.filter((keyword) => !resume.includes(keyword.toLowerCase())).slice(0, 20);
  const matchedSkills = extractSkills(`${resumeText} ${jobDescription}`);
  const coverage = jobKeywords.length ? matchedKeywords.length / jobKeywords.length : 0;
  const score = Math.min(98, Math.max(25, Math.round(coverage * 82 + Math.min(matchedSkills.length, 8) * 2)));
  return {
    score,
    matchedKeywords,
    missingKeywords,
    matchedSkills,
    recruiterSummary: score >= 80 ? 'Strong match with clear keyword alignment.' : score >= 60 ? 'Good base, but missing several role-specific keywords.' : 'Needs stronger targeting before applying.'
  };
}

function importantKeywords(text) {
  const stop = new Set([
    'and', 'the', 'with', 'for', 'you', 'your', 'our', 'will', 'are', 'from', 'that', 'this', 'have', 'has',
    'role', 'team', 'work', 'job', 'experience', 'skills', 'requirements', 'description', 'what', 'need',
    'youll', "you'll", 'will', 'responsibilities', 'qualifications', 'about', 'company', 'benefits'
  ]);
  const words = (text.match(/[a-zA-Z][a-zA-Z+#.-]{2,}/g) || [])
    .map((word) => word.toLowerCase())
    .filter((word) => !stop.has(word));
  const counts = new Map();
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 35).map(([word]) => word);
}

function extractSkills(text) {
  const catalog = [
    'Python', 'Java', 'JavaScript', 'TypeScript', 'React', 'Node.js', 'SQL', 'PostgreSQL', 'MySQL',
    'AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes', 'Airflow', 'Spark', 'Kafka', 'Tableau', 'Power BI',
    'Machine Learning', 'Deep Learning', 'NLP', 'LLM', 'RAG', 'PyTorch', 'TensorFlow', 'Scikit-learn',
    'Pandas', 'NumPy', 'XGBoost', 'LightGBM', 'MLOps', 'CI/CD', 'Git', 'REST API', 'FastAPI', 'Django'
  ];
  const haystack = text.toLowerCase();
  return catalog.filter((skill) => haystack.includes(skill.toLowerCase()));
}

function buildTailoredResume(profile, baseText, jobDescription, analysis) {
  const name = [profile.firstName, profile.lastName].filter(Boolean).join(' ') || 'Candidate';
  const contact = [profile.email, profile.phone, profile.linkedinUrl, profile.githubUrl].filter(Boolean).join(' | ');
  const highlights = mergeUnique(profile.skills || [], analysis.matchedSkills || [], analysis.missingKeywords.slice(0, 8));
  return [
    name,
    contact,
    '',
    'TARGETED SUMMARY',
    `Candidate targeting this role with experience aligned to ${analysis.matchedKeywords.slice(0, 8).join(', ') || 'the listed requirements'}. Focus areas include ${highlights.slice(0, 10).join(', ')}.`,
    '',
    'CORE SKILLS',
    highlights.join(', '),
    '',
    'RECRUITER NOTES',
    `ATS Score: ${analysis.score}%. ${analysis.recruiterSummary}`,
    `Keywords to reinforce during review: ${analysis.missingKeywords.slice(0, 10).join(', ') || 'none'}.`,
    '',
    'BASE RESUME CONTENT',
    baseText.slice(0, 12000),
    '',
    'JOB DESCRIPTION USED',
    jobDescription.slice(0, 5000)
  ].join('\n');
}

function mergeUnique(...lists) {
  return [...new Set(lists.flat().filter(Boolean).map((item) => String(item).trim()).filter(Boolean))];
}

async function downloadText(filename, content) {
  await chrome.downloads.download({
    url: `data:text/plain;charset=utf-8,${encodeURIComponent(content)}`,
    filename,
    saveAs: false
  });
}

function notifySession(tabId) {
  chrome.runtime.sendMessage({ type: 'SESSION_UPDATED', tabId }).catch(() => {});
}

async function ensureContentScripts(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'JOBAGENT_READ_PAGE' });
    return;
  } catch {
    const tab = await chrome.tabs.get(tabId);
    if (!/^https?:\/\//i.test(tab.url || '')) {
      throw new Error('JobAgent can only read normal http/https pages. Open a job page, not chrome:// or extension pages.');
    }
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [
        'content/page-reader.js',
        'content/form-filler.js',
        'content/navigator.js',
        'content/overlay.js',
        'content/content-script.js'
      ]
    });
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function providerDefaultModel(provider) {
  if (provider === 'openai' || provider === 'codex') return 'gpt-4o';
  if (provider === 'anthropic') return 'claude-3-5-sonnet-latest';
  if (provider === 'ollama') return 'llama3.1';
  return 'local-built-in';
}
