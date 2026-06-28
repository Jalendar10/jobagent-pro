const PROFILE_KEY = 'jobagent_profile';

export async function getProfile() {
  const data = await chrome.storage.local.get(PROFILE_KEY);
  return data[PROFILE_KEY] || defaultProfile();
}

export async function saveProfile(profile) {
  await chrome.storage.local.set({ [PROFILE_KEY]: profile });
  return profile;
}

export function defaultProfile() {
  return {
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    linkedinUrl: '',
    githubUrl: '',
    portfolioUrl: '',
    currentTitle: '',
    yearsExperience: '',
    desiredSalary: '',
    workAuthorization: '',
    highestDegree: '',
    skills: [],
    education: [],
    experience: [],
    preferences: {
      targetRoles: [],
      targetLocations: [],
      remotePreference: 'remote_first',
      autoApply: false,
      requireConfirmation: true,
      preferredLLMProvider: 'ollama'
    }
  };
}
