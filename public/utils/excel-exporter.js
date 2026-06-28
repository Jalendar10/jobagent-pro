export async function exportJobLog() {
  return chrome.runtime.sendMessage({ type: 'DOWNLOAD_EXCEL' });
}
