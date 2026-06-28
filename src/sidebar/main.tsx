import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BriefcaseBusiness, Download, Pause, Play, RefreshCw, Settings, UserRound } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import mammoth from 'mammoth/mammoth.browser';
import './styles.css';

const extensionApi = globalThis.chrome;
const runtime = extensionApi?.runtime;
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).toString();

type Provider = 'local' | 'ollama' | 'openai' | 'codex' | 'anthropic' | 'custom';
type ViewName = 'agent' | 'profile' | 'jobs' | 'settings';

type LlmSettings = {
  provider: Provider;
  model: string;
  ollamaEndpoint: string;
  apiKey: string;
  baseUrl: string;
};

type SettingsState = {
  llm: LlmSettings;
  requireConfirmation: boolean;
  actionDelayMs: number;
  maxApplicationsPerSession: number;
};

type AtsResult = {
  score: number;
  matchedKeywords: string[];
  missingKeywords: string[];
  matchedSkills: string[];
  recruiterSummary: string;
};

type ResumeVersion = {
  id: string;
  filename: string;
  createdAt: string;
  atsScore: number;
  missingKeywords: string[];
  source: string;
  content: string;
};

type ProfileState = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  linkedinUrl: string;
  githubUrl: string;
  currentTitle: string;
  desiredSalary: string;
  skills: string[];
  resumeText: string;
  resumeVersions: ResumeVersion[];
  resumeFileName?: string;
  resumeUploadedAt?: string;
  latestAtsResult?: AtsResult | null;
  latestGeneratedResume?: string;
  latestResumeFilename?: string;
};

type ChatEntry = {
  id: string;
  role: 'user' | 'agent';
  text: string;
  timestamp: number;
};

type TaskItem = {
  id: string;
  label: string;
  status?: string;
};

type SessionState = {
  id: string;
  tabId: number;
  title: string;
  host: string;
  status: 'idle' | 'running' | 'paused' | 'complete' | string;
  chatLog: ChatEntry[];
  taskQueue: TaskItem[];
};

type ActiveTab = {
  id: number;
  title?: string;
  url?: string;
};

type JobRecord = {
  id: string;
  jobTitle?: string;
  company?: string;
  location?: string;
  jobUrl?: string;
};

type BootstrapState = {
  sessions: SessionState[];
  jobs: JobRecord[];
  activeSession: SessionState | null;
  activeTab: ActiveTab | null;
};

type JobDetails = {
  title?: string;
  company?: string;
  location?: string;
  salary?: string;
  description?: string;
};

type PageState = {
  text?: string;
  cleanedText?: string;
  jobDetails?: JobDetails;
};

type ApiResponse<T = Record<string, unknown>> = T & {
  ok?: boolean;
  error?: string;
};

function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapState>({ sessions: [], jobs: [], activeSession: null, activeTab: null });
  const [goal, setGoal] = useState('');
  const [view, setView] = useState<ViewName>('agent');
  const [settings, setSettings] = useState<SettingsState>(defaultSettings);
  const [profile, setProfile] = useState<ProfileState>(defaultProfile);
  const [notice, setNotice] = useState('');
  const activeSession = bootstrap.activeSession;

  useEffect(() => {
    refresh();
    extensionApi?.storage.local.get(['jobagent_settings', 'jobagent_profile']).then((data: Record<string, unknown>) => {
      setSettings({ ...defaultSettings, ...((data.jobagent_settings || {}) as Partial<SettingsState>) });
      setProfile({ ...defaultProfile, ...((data.jobagent_profile || {}) as Partial<ProfileState>) });
    });
    const listener = (message: { type?: string }) => {
      if (message.type === 'SESSION_UPDATED' || message.type === 'ACTIVE_TAB_CHANGED') refresh();
    };
    runtime?.onMessage.addListener(listener);
    return () => runtime?.onMessage.removeListener(listener);
  }, []);

  async function refresh() {
    const data = await sendMessage<BootstrapState>({ type: 'GET_BOOTSTRAP' });
    if (data?.ok) setBootstrap(data);
    else setNotice(data?.error || 'Extension background is not available. Reload the extension.');
    extensionApi?.storage.local.get(['jobagent_settings', 'jobagent_profile']).then((stored: Record<string, unknown>) => {
      if (stored.jobagent_settings) setSettings({ ...defaultSettings, ...(stored.jobagent_settings as Partial<SettingsState>) });
      if (stored.jobagent_profile) setProfile({ ...defaultProfile, ...(stored.jobagent_profile as Partial<ProfileState>) });
    });
  }

  async function sendChat() {
    if (!goal.trim() || !bootstrap.activeTab?.id) return;
    const response = await sendMessage({ type: 'RUN_AGENT_TASK', tabId: bootstrap.activeTab.id, goal });
    if (!response?.ok) {
      setNotice(response?.error || 'Could not send the message.');
      return;
    }
    setGoal('');
    await refresh();
  }

  async function pauseTask() {
    if (!bootstrap.activeTab?.id) return;
    await sendMessage({ type: 'PAUSE_AGENT', tabId: bootstrap.activeTab.id });
    await refresh();
  }

  async function saveSettings(next: SettingsState) {
    try {
      await extensionApi?.storage.local.set({ jobagent_settings: next });
      setSettings(next);
      setNotice('Settings saved.');
    } catch (error) {
      setNotice(`Settings save failed: ${errorMessage(error)}`);
    }
  }

  async function saveProfile(next: ProfileState) {
    const validation = validateProfile(next);
    if (!validation.ok) {
      setNotice(validation.message ?? 'Profile validation failed.');
      return;
    }
    try {
      await extensionApi?.storage.local.set({ jobagent_profile: next });
      setProfile(next);
      setNotice('Profile saved.');
    } catch (error) {
      setNotice(`Profile save failed: ${errorMessage(error)}`);
    }
  }

  const host = activeSession?.host || 'No active tab';

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="logo"><BriefcaseBusiness size={17} /></div>
          <div>
            <h1>JobAgent Pro</h1>
            <p>Tab: {host} <span className={activeSession?.status === 'running' ? 'live' : 'idle'}>{activeSession?.status || 'idle'}</span></p>
          </div>
        </div>
        <button className="iconButton" title="Settings" onClick={() => setView(view === 'settings' ? 'agent' : 'settings')}>
          <Settings size={18} />
        </button>
      </header>
      {notice && <div className="notice" role="status">{notice}</div>}

      <nav className="sessionRail" aria-label="Sessions">
        {bootstrap.sessions.map((session) => (
          <button key={session.id} className={session.tabId === activeSession?.tabId ? 'sessionPill active' : 'sessionPill'} title={session.title}>
            <span>{session.host}</span>
            {session.status === 'running' && <b />}
          </button>
        ))}
      </nav>

      <div className="viewTabs">
        <button className={view === 'agent' ? 'active' : ''} onClick={() => setView('agent')}>Agent</button>
        <button className={view === 'profile' ? 'active' : ''} onClick={() => setView('profile')}><UserRound size={14} /> Profile</button>
        <button className={view === 'jobs' ? 'active' : ''} onClick={() => setView('jobs')}>Jobs</button>
      </div>

      {view === 'agent' && (
        <>
          <AgentChat session={activeSession} />
          <TaskQueue session={activeSession} />
          <form className="commandBar" onSubmit={(event) => { event.preventDefault(); sendChat(); }}>
            <textarea value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Open a job URL, then type: check ATS score, create resume, apply..." rows={2} />
            <div className="commandActions">
              <button type="button" className="secondary" onClick={refresh}><RefreshCw size={15} /> Refresh</button>
              <button type="button" className="secondary" onClick={pauseTask}><Pause size={15} /> Pause</button>
              <button type="submit"><Play size={15} /> Send</button>
            </div>
          </form>
        </>
      )}

      {view === 'profile' && <ProfileManager profile={profile} settings={settings} onSave={saveProfile} activeTabId={bootstrap.activeTab?.id} setNotice={setNotice} />}
      {view === 'settings' && <SettingsPanel settings={settings} onSave={saveSettings} />}
      {view === 'jobs' && <JobLog jobs={bootstrap.jobs} onExport={() => sendMessage({ type: 'DOWNLOAD_EXCEL' })} />}
    </div>
  );
}

function AgentChat({ session }: { session: SessionState | null }) {
  const rows = session?.chatLog || [];
  return (
    <main className="chatLog">
      {rows.map((entry) => (
        <article key={entry.id} className={entry.role === 'user' ? 'message user' : 'message'}>
          <span>{new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          <p>{entry.text}</p>
        </article>
      ))}
    </main>
  );
}

function TaskQueue({ session }: { session: SessionState | null }) {
  const tasks = session?.taskQueue || [];
  return (
    <section className="queue">
      <h2>Task Queue</h2>
      {tasks.length ? tasks.map((task) => (
        <div className="queueRow" key={task.id}><span className="dot" />{task.label}</div>
      )) : <p>No active tasks.</p>}
    </section>
  );
}

type ProfileManagerProps = {
  profile: ProfileState;
  settings: SettingsState;
  onSave: (profile: ProfileState) => Promise<void>;
  activeTabId?: number;
  setNotice: React.Dispatch<React.SetStateAction<string>>;
};

function ProfileManager({ profile, settings, onSave, activeTabId, setNotice }: ProfileManagerProps) {
  const [draft, setDraft] = useState<ProfileState>(profile);
  const [resumeText, setResumeText] = useState(profile.resumeText || '');
  const [jobDescription, setJobDescription] = useState('');
  const [atsResult, setAtsResult] = useState<AtsResult | null>(profile.latestAtsResult || null);
  const [generatedResume, setGeneratedResume] = useState(profile.latestGeneratedResume || '');
  useEffect(() => {
    setDraft(profile);
    setResumeText(profile.resumeText || '');
    setAtsResult(profile.latestAtsResult || null);
    setGeneratedResume(profile.latestGeneratedResume || '');
  }, [profile]);
  const update = (key: keyof ProfileState, value: string | string[]) => setDraft((current) => ({ ...current, [key]: value }));

  async function uploadResume(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await readResumeFile(file);
    const skills = mergeUnique(draft.skills || [], extractSkills(text));
    const next = {
      ...draft,
      resumeFileName: file.name,
      resumeUploadedAt: new Date().toISOString(),
      resumeText: text,
      skills
    };
    setResumeText(text);
    setDraft(next);
    setNotice(`Resume uploaded. Extracted ${skills.length} skills.`);
  }

  async function importCurrentPageJob() {
    if (!activeTabId) return;
    const response = await sendMessage<{ page?: PageState }>({ type: 'READ_PAGE', tabId: activeTabId });
    if (!response?.ok) {
      setNotice(response?.error || 'Could not read the current page.');
      return;
    }
    const details = response.page?.jobDetails || {};
    setJobDescription(getCleanJobDescription(response.page));
    setNotice(`Imported job description${details.title ? ` for ${details.title}` : ''}.`);
  }

  async function generateTailoredResume() {
    const baseText = resumeText || draft.resumeText || '';
    if (!baseText.trim()) {
      setNotice('Upload your current resume first.');
      return;
    }
    let activeJobDescription = jobDescription;
    if (!activeJobDescription.trim()) {
      if (!activeTabId) {
        setNotice('Open a job URL first.');
        return;
      }
      setNotice('Reading the open job page...');
      const response = await sendMessage<{ page?: PageState }>({ type: 'READ_PAGE', tabId: activeTabId });
      if (!response?.ok) {
        setNotice(response?.error || 'Could not read the current job page.');
        return;
      }
      activeJobDescription = getCleanJobDescription(response.page);
      setJobDescription(activeJobDescription);
    }
    if (activeJobDescription.trim().length < 200) {
      setNotice('I could not find enough job description text on the open page.');
      return;
    }
    const analysis = scoreResumeForJob(baseText, activeJobDescription, draft.skills || []);
    setNotice('Creating ATS resume...');
    let tailored = buildTailoredResume(draft, baseText, activeJobDescription, analysis);
    let source = 'local built-in';
    if (settings?.llm?.provider && settings.llm.provider !== 'local') {
      const aiResponse = await sendMessage<{ content?: string }>({
        type: 'GENERATE_RESUME_AI',
        payload: { profile: draft, resumeText: baseText, jobDescription: activeJobDescription, analysis }
      });
      if (aiResponse?.ok && aiResponse.content?.trim()) {
        tailored = aiResponse.content.trim();
        source = `${settings.llm.provider} model`;
      } else {
        setNotice(`Model resume generation failed: ${aiResponse?.error || 'unknown error'}. Used local fallback.`);
      }
    }
    const version = {
      id: crypto.randomUUID(),
      filename: `tailored_resume_${new Date().toISOString().slice(0, 10)}.txt`,
      createdAt: new Date().toISOString(),
      atsScore: analysis.score,
      missingKeywords: analysis.missingKeywords,
      source,
      content: tailored
    };
    const next = {
      ...draft,
      resumeText: baseText,
      skills: mergeUnique(draft.skills || [], analysis.matchedSkills),
      latestAtsResult: analysis,
      latestGeneratedResume: tailored,
      latestResumeFilename: version.filename,
      resumeVersions: [...(draft.resumeVersions || []), version]
    };
    setAtsResult(analysis);
    setGeneratedResume(tailored);
    setDraft(next);
    await onSave(next);
    downloadText(version.filename, tailored);
    setNotice(`Tailored resume created with ${source}. ATS score: ${analysis.score}%.`);
  }

  async function uploadLatestResume() {
    const content = generatedResume || draft.latestGeneratedResume;
    if (!content?.trim()) {
      setNotice('Generate a tailored resume first.');
      return;
    }
    if (!activeTabId) {
      setNotice('Open a job application tab before uploading.');
      return;
    }
    const response = await sendMessage({
      type: 'EXECUTE_ACTION',
      tabId: activeTabId,
      action: 'upload_file',
      parameters: {
        filename: 'tailored_resume.txt',
        content
      }
    });
    setNotice(response?.ok ? 'Latest resume attached to the page upload field.' : response?.error || 'Could not upload latest resume.');
  }

  return (
    <section className="panelView">
      <h2>User Profile</h2>
      <div className="grid2">
        <Field label="First name" value={draft.firstName} onChange={(value) => update('firstName', value)} />
        <Field label="Last name" value={draft.lastName} onChange={(value) => update('lastName', value)} />
        <Field label="Email" value={draft.email} onChange={(value) => update('email', value)} />
        <Field label="Phone" value={draft.phone} onChange={(value) => update('phone', value)} />
        <Field label="LinkedIn" value={draft.linkedinUrl} onChange={(value) => update('linkedinUrl', value)} />
        <Field label="GitHub" value={draft.githubUrl} onChange={(value) => update('githubUrl', value)} />
        <Field label="Current title" value={draft.currentTitle} onChange={(value) => update('currentTitle', value)} />
        <Field label="Desired salary" value={draft.desiredSalary} onChange={(value) => update('desiredSalary', value)} />
      </div>
      <label className="field full">
        <span>Skills</span>
        <textarea value={(draft.skills || []).join(', ')} onChange={(event) => update('skills', event.target.value.split(',').map((item) => item.trim()).filter(Boolean))} rows={3} />
      </label>
      <section className="resumeBox">
        <h2>Resume Reader</h2>
        <label className="fileDrop">
          <input type="file" accept=".txt,.pdf,.doc,.docx,.rtf" onChange={uploadResume} />
          <span>{draft.resumeFileName ? `Uploaded: ${draft.resumeFileName}` : 'Upload current resume'}</span>
        </label>
        <label className="field full">
          <span>Cleaned job description</span>
          <textarea value={jobDescription} onChange={(event) => setJobDescription(event.target.value)} rows={5} placeholder="Auto-read from open job URL. Paste only if the page blocks reading." />
        </label>
        <div className="commandActions">
          <button type="button" className="secondary" onClick={importCurrentPageJob}>Import Job</button>
          <button type="button" onClick={generateTailoredResume}>ATS + Resume</button>
        </div>
        {atsResult && (
          <div className="atsPanel">
            <strong>ATS Score: {atsResult.score}%</strong>
            <span>Matched: {atsResult.matchedKeywords.slice(0, 12).join(', ') || 'none'}</span>
            <span>Missing: {atsResult.missingKeywords.slice(0, 12).join(', ') || 'none'}</span>
            <span>Recruiter view: {atsResult.recruiterSummary}</span>
          </div>
        )}
        {generatedResume && (
          <label className="field full">
            <span>Latest tailored resume</span>
            <textarea value={generatedResume} onChange={(event) => setGeneratedResume(event.target.value)} rows={8} />
          </label>
        )}
        {generatedResume && <button type="button" className="secondary fullButton" onClick={uploadLatestResume}>Upload Latest to Page</button>}
      </section>
      <button onClick={() => onSave({ ...draft, resumeText, latestAtsResult: atsResult, latestGeneratedResume: generatedResume })}>Save profile</button>
    </section>
  );
}

type SettingsPanelProps = {
  settings: SettingsState;
  onSave: (settings: SettingsState) => Promise<void>;
};

function SettingsPanel({ settings, onSave }: SettingsPanelProps) {
  const [draft, setDraft] = useState<SettingsState>(settings);
  const [testStatus, setTestStatus] = useState('');
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  useEffect(() => setDraft(settings), [settings]);
  const llm = { ...defaultSettings.llm, ...(draft.llm || {}) };
  const updateLlm = (key: keyof LlmSettings, value: string) => setDraft((current) => ({ ...current, llm: { ...current.llm, [key]: value } }));
  const changeProvider = (provider: Provider) => {
    const model = providerDefaultModel(provider);
    setModelOptions(model === 'local-built-in' ? [model] : []);
    setDraft((current) => ({
      ...current,
      llm: {
        ...current.llm,
        provider,
        model,
        baseUrl: provider === 'custom' ? current.llm.baseUrl : ''
      }
    }));
  };
  async function loadModels() {
    setTestStatus('Loading models...');
    const response = await sendMessage<{ models?: string[] }>({ type: 'LIST_AI_MODELS', config: llm });
    if (!response?.ok) {
      setTestStatus(response?.error || 'Could not load models.');
      return;
    }
    const models = response.models || [];
    setModelOptions(models);
    if (models.length && !models.includes(llm.model)) {
      updateLlm('model', models[0]);
    }
    setTestStatus(models.length ? `Loaded ${models.length} models.` : 'No models found.');
  }
  async function testConnection() {
    setTestStatus('Testing...');
    const response = await sendMessage({ type: 'TEST_AI_CONNECTION', config: llm });
    if (!response?.ok) {
      setTestStatus(response?.error || 'Connection failed.');
      return;
    }
    const modelsResponse = await sendMessage<{ models?: string[] }>({ type: 'LIST_AI_MODELS', config: llm });
    if (modelsResponse?.ok) {
      const models = modelsResponse.models || [];
      setModelOptions(models);
      if (models.length && !models.includes(llm.model)) {
        updateLlm('model', models[0]);
      }
      setTestStatus(`Connected. Loaded ${models.length} models.`);
    } else {
      setTestStatus(`Connected. ${modelsResponse?.error || 'Models could not be loaded automatically.'}`);
    }
  }
  return (
    <section className="panelView">
      <h2>Settings</h2>
      <label className="field">
        <span>AI Mode</span>
        <select value={llm.provider} onChange={(event) => changeProvider(event.target.value as Provider)}>
          <option value="local">Local built-in chat</option>
          <option value="ollama">Ollama local</option>
          <option value="openai">OpenAI / ChatGPT API</option>
          <option value="codex">Codex-style OpenAI model</option>
          <option value="anthropic">Anthropic</option>
          <option value="custom">Custom endpoint</option>
        </select>
      </label>
      <label className="field">
        <span>Model</span>
        <select value={llm.model} onChange={(event) => updateLlm('model', event.target.value)}>
          {modelOptions.length ? modelOptions.map((model) => (
            <option key={model} value={model}>{model}</option>
          )) : <option value={llm.model}>{llm.model || 'Load models first'}</option>}
        </select>
      </label>
      <Field label="API key" type="password" value={llm.apiKey || ''} onChange={(value) => updateLlm('apiKey', value)} />
      <Field label="Ollama endpoint" value={llm.ollamaEndpoint} onChange={(value) => updateLlm('ollamaEndpoint', value)} />
      <Field label="Custom/OpenAI base URL" value={llm.baseUrl || ''} onChange={(value) => updateLlm('baseUrl', value)} />
      <div className="helperText">
        Local built-in mode never calls a model. Ollama uses your local server. OpenAI/ChatGPT and Codex-style modes use your API key from this browser extension. A Chrome extension cannot directly run the Codex CLI; use a custom local endpoint if you wrap a CLI/model server yourself.
      </div>
      <div className="commandActions">
        <button type="button" className="secondary" onClick={loadModels}>Load Models</button>
        <button type="button" className="secondary" onClick={testConnection}>Test Model</button>
        <button type="button" onClick={() => onSave(draft)}>Save settings</button>
      </div>
      {testStatus && <div className="notice inlineNotice">{testStatus}</div>}
      <div className="settingRow">
        <span>Require confirmation</span>
        <input type="checkbox" checked={draft.requireConfirmation} onChange={(event) => setDraft((current) => ({ ...current, requireConfirmation: event.target.checked }))} />
      </div>
      <div className="settingRow">
        <span>Action delay</span>
        <input type="range" min="300" max="2500" value={draft.actionDelayMs} onChange={(event) => setDraft((current) => ({ ...current, actionDelayMs: Number(event.target.value) }))} />
      </div>
    </section>
  );
}

function JobLog({ jobs, onExport }: { jobs: JobRecord[]; onExport: () => Promise<unknown> }) {
  return (
    <section className="panelView">
      <div className="splitHeader">
        <h2>Job Log</h2>
        <button className="secondary" onClick={onExport}><Download size={15} /> Export</button>
      </div>
      <div className="jobRows">
        {jobs.length ? jobs.slice().reverse().map((job) => <JobRow key={job.id} job={job} />) : <p>No saved jobs yet.</p>}
      </div>
    </section>
  );
}

function JobRow({ job }: { job: JobRecord }) {
  return (
    <article className="jobRow">
      <strong>{job.jobTitle || 'Untitled role'}</strong>
      <span>{[job.company, job.location].filter(Boolean).join(' · ') || 'Company unknown'}</span>
      {job.jobUrl && <a href={job.jobUrl} target="_blank" rel="noreferrer">Open link</a>}
    </article>
  );
}

function Field({ label, value, onChange, type = 'text' }: { label: string; value?: string; onChange: (value: string) => void; type?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type={type} value={value || ''} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

const defaultSettings: SettingsState = {
  llm: { provider: 'local', model: 'llama3.1', ollamaEndpoint: 'http://localhost:11434', apiKey: '', baseUrl: '' },
  requireConfirmation: true,
  actionDelayMs: 900,
  maxApplicationsPerSession: 20
};

function providerDefaultModel(provider: Provider) {
  if (provider === 'openai' || provider === 'codex') return 'gpt-4o';
  if (provider === 'anthropic') return 'claude-3-5-sonnet-latest';
  if (provider === 'ollama') return 'llama3.1';
  return 'local-built-in';
}

const defaultProfile: ProfileState = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  linkedinUrl: '',
  githubUrl: '',
  currentTitle: '',
  desiredSalary: '',
  skills: [],
  resumeText: '',
  resumeVersions: []
};

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found.');
createRoot(rootElement).render(<App />);

async function sendMessage<T extends Record<string, unknown> = Record<string, unknown>>(message: Record<string, unknown>): Promise<ApiResponse<T>> {
  try {
    if (!runtime) return { ok: false, error: 'Extension runtime is not available.' } as ApiResponse<T>;
    return await runtime.sendMessage(message) as ApiResponse<T>;
  } catch (error) {
    return { ok: false, error: errorMessage(error) } as ApiResponse<T>;
  }
}

function validateProfile(profile: ProfileState): { ok: boolean; message?: string } {
  if (!profile.firstName?.trim()) return { ok: false, message: 'First name is required before saving.' };
  if (!profile.lastName?.trim()) return { ok: false, message: 'Last name is required before saving.' };
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) return { ok: false, message: 'Email format looks invalid.' };
  return { ok: true };
}

async function readResumeFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const lowerName = file.name.toLowerCase();
  if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return extractPdfText(buffer);
  }
  if (lowerName.endsWith('.docx')) {
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    return normalizeResumeText(result.value);
  }
  const raw = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(buffer));
  return raw.replace(/\s+/g, ' ').trim().slice(0, 30000);
}

async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => 'str' in item ? item.str : '').join(' '));
  }
  return normalizeResumeText(pages.join('\n'));
}

function normalizeResumeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 30000);
}

function getCleanJobDescription(page: PageState = {}): string {
  return [
    page.jobDetails?.title ? `Role: ${page.jobDetails.title}` : '',
    page.jobDetails?.company ? `Company: ${page.jobDetails.company}` : '',
    page.jobDetails?.location ? `Location: ${page.jobDetails.location}` : '',
    page.jobDetails?.salary ? `Salary: ${page.jobDetails.salary}` : '',
    page.jobDetails?.description || page.cleanedText || page.text || ''
  ].filter(Boolean).join('\n');
}

function extractSkills(text: string): string[] {
  const catalog = [
    'Python', 'Java', 'JavaScript', 'TypeScript', 'React', 'Node.js', 'SQL', 'PostgreSQL', 'MySQL',
    'AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes', 'Airflow', 'Spark', 'Kafka', 'Tableau', 'Power BI',
    'Machine Learning', 'Deep Learning', 'NLP', 'LLM', 'RAG', 'PyTorch', 'TensorFlow', 'Scikit-learn',
    'Pandas', 'NumPy', 'XGBoost', 'LightGBM', 'MLOps', 'CI/CD', 'Git', 'REST API', 'FastAPI', 'Django'
  ];
  const haystack = text.toLowerCase();
  return catalog.filter((skill) => haystack.includes(skill.toLowerCase()));
}

function scoreResumeForJob(resumeText: string, jobDescription: string, skills: string[]): AtsResult {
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

function importantKeywords(text: string): string[] {
  const stop = new Set([
    'and', 'the', 'with', 'for', 'you', 'your', 'our', 'will', 'are', 'from', 'that', 'this', 'have', 'has',
    'role', 'team', 'work', 'job', 'experience', 'skills', 'requirements', 'description', 'what', 'need',
    'youll', "you'll", 'responsibilities', 'qualifications', 'about', 'company', 'benefits'
  ]);
  const words = (text.match(/[a-zA-Z][a-zA-Z+#.-]{2,}/g) || [])
    .map((word) => word.toLowerCase())
    .filter((word) => !stop.has(word));
  const counts = new Map();
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 35).map(([word]) => word);
}

function buildTailoredResume(profile: ProfileState, baseText: string, jobDescription: string, analysis: AtsResult): string {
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

function mergeUnique(...lists: Array<Array<string | undefined> | string[]>): string[] {
  return [...new Set(lists.flat().filter(Boolean).map((item) => String(item).trim()).filter(Boolean))];
}

function downloadText(filename: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
