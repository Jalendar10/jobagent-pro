chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type !== 'GENERATE_RESUME_PDF') return false;
  generateResumePDF(message.resumeData, message.jobTitle, message.company)
    .then(sendResponse)
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});

async function generateResumePDF(resumeData = {}, jobTitle = 'Role', company = 'Company') {
  const name = resumeData.name || [resumeData.firstName, resumeData.lastName].filter(Boolean).join(' ') || 'Candidate';
  const content = [
    name,
    [resumeData.email, resumeData.phone, resumeData.linkedinUrl, resumeData.githubUrl].filter(Boolean).join(' | '),
    '',
    'Summary',
    resumeData.summary || `Tailored resume for ${jobTitle} at ${company}.`,
    '',
    'Skills',
    (resumeData.skills || []).join(', '),
    ...(resumeData.experience || []).flatMap((exp) => ['', `${exp.title || ''} ${exp.company ? `- ${exp.company}` : ''}`, ...(exp.bullets || [])])
  ].join('\n');
  const filename = `${slug(name)}_${slug(company)}_${slug(jobTitle)}_${new Date().toISOString().slice(0, 10)}.pdf`;
  return { ok: true, filename, base64: makeSimplePdfDataUri(content) };
}

function slug(value) {
  return String(value).replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 40);
}

function makeSimplePdfDataUri(text) {
  const escaped = text
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)')
    .split('\n')
    .slice(0, 46)
    .map((line, index) => `BT /F1 10 Tf 48 ${744 - index * 14} Td (${line.slice(0, 95)}) Tj ET`)
    .join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    `5 0 obj << /Length ${escaped.length} >> stream\n${escaped}\nendstream endobj`
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(pdf.length);
    pdf += `${object}\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  pdf += `trailer << /Root 1 0 R /Size ${objects.length + 1} >>\nstartxref\n${xref}\n%%EOF`;
  return `data:application/pdf;base64,${btoa(unescape(encodeURIComponent(pdf)))}`;
}
