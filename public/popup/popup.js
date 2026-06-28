document.getElementById('open').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const response = await chrome.runtime.sendMessage({ type: 'OPEN_SIDEBAR', tab });
    if (!response?.ok) throw new Error(response?.error || 'Could not open side panel');
    window.close();
  } catch (error) {
    button.disabled = false;
    button.textContent = error.message;
  }
});
