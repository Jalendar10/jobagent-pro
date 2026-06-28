const JOB_KEY = 'jobagent_job_log';

export async function listJobs() {
  const data = await chrome.storage.local.get(JOB_KEY);
  return data[JOB_KEY] || [];
}

export async function saveJob(job) {
  const jobs = await listJobs();
  const next = { id: crypto.randomUUID(), dateApplied: new Date().toISOString(), applicationStatus: 'saved', ...job };
  await chrome.storage.local.set({ [JOB_KEY]: [...jobs, next] });
  return next;
}
