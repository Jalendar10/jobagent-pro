const LOG_KEY = 'jobagent_job_log';

export async function appendJobLog(jobRecord) {
  const current = await chrome.storage.local.get(LOG_KEY);
  const rows = current[LOG_KEY] || [];
  const next = [
    ...rows,
    {
      id: jobRecord.id || crypto.randomUUID(),
      dateApplied: new Date().toISOString(),
      ...jobRecord
    }
  ];
  await chrome.storage.local.set({ [LOG_KEY]: next });
  return next[next.length - 1];
}

export async function listJobLogs() {
  const current = await chrome.storage.local.get(LOG_KEY);
  return current[LOG_KEY] || [];
}

export async function downloadCsvLog() {
  const rows = await listJobLogs();
  const header = ['Date', 'Job Title', 'Company', 'Location', 'Salary', 'Board', 'URL', 'Status', 'Resume', 'Notes'];
  const body = rows.map((row) => [
    row.dateApplied,
    row.jobTitle,
    row.company,
    row.location,
    row.salary,
    row.jobBoardSource,
    row.jobUrl,
    row.applicationStatus,
    row.resumeVersionUsed,
    row.notes
  ]);
  const csv = [header, ...body].map((line) => line.map(csvCell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  await chrome.downloads.download({
    url,
    filename: `JobApplications_${new Date().getFullYear()}.csv`,
    saveAs: false
  });
}

function csvCell(value = '') {
  return `"${String(value).replaceAll('"', '""')}"`;
}
