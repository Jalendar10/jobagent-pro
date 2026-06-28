const SESSION_PREFIX = 'session_';

export class SessionManager {
  createSession(tabId, tab = {}) {
    return {
      id: crypto.randomUUID(),
      tabId,
      title: tab.title || 'Untitled tab',
      url: tab.url || '',
      host: safeHost(tab.url),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      status: 'idle',
      currentTask: null,
      taskQueue: [],
      taskHistory: [],
      jobsApplied: [],
      chatLog: [
        {
          id: crypto.randomUUID(),
          role: 'agent',
          text: 'Session ready. Open a job page or enter an instruction.',
          timestamp: Date.now()
        }
      ],
      agentLoopState: { step: 0 }
    };
  }

  async persistSession(session) {
    const next = { ...session, updatedAt: Date.now(), host: safeHost(session.url) };
    await chrome.storage.session.set({ [SESSION_PREFIX + next.tabId]: next });
    return next;
  }

  async restoreSession(tabId, tab = {}) {
    const key = SESSION_PREFIX + tabId;
    const data = await chrome.storage.session.get(key);
    const existing = data[key];
    if (existing) {
      return this.persistSession({
        ...existing,
        title: tab.title || existing.title,
        url: tab.url || existing.url,
        host: safeHost(tab.url || existing.url)
      });
    }
    const created = this.createSession(tabId, tab);
    await this.persistSession(created);
    return created;
  }

  async listSessions() {
    const all = await chrome.storage.session.get(null);
    return Object.entries(all)
      .filter(([key]) => key.startsWith(SESSION_PREFIX))
      .map(([, value]) => value)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  async appendChat(tabId, message) {
    const session = await this.restoreSession(tabId);
    session.chatLog = [
      ...session.chatLog,
      { id: crypto.randomUUID(), timestamp: Date.now(), ...message }
    ].slice(-200);
    return this.persistSession(session);
  }

  async setStatus(tabId, status) {
    const session = await this.restoreSession(tabId);
    session.status = status;
    return this.persistSession(session);
  }
}

function safeHost(url) {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : 'new tab';
  } catch {
    return 'new tab';
  }
}
