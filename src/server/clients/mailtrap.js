// Demo only. Never fall back to SMTP or Mailtrap's delivery API.
export async function captureEmail({ to, subject, text, html, logo }) {
  const token = process.env.MAILTRAP_API_TOKEN?.trim();
  const inbox = process.env.MAILTRAP_INBOX_ID?.trim();
  if (!token || !inbox || !/^[1-9]\d*$/.test(inbox)) {
    throw new Error('Mailtrap Sandbox requires MAILTRAP_API_TOKEN and a numeric MAILTRAP_INBOX_ID');
  }

  const response = await fetch(`https://sandbox.api.mailtrap.io/api/send/${inbox}`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: { name: 'Writing Studio Center', email: 'tutoring@example.com' },
      to: [{ email: to }],
      subject, text, html,
      attachments: logo ? [{
        filename: 'CAE.jpg', type: 'image/jpeg', disposition: 'inline',
        content_id: 'logo', content: logo,
      }] : undefined,
    }),
  });

  if (!response.ok) throw new Error(`Mailtrap Sandbox returned HTTP ${response.status}`);
  const result = await response.json();
  if (result?.success !== true) throw new Error('Mailtrap did not confirm capture');
  return result;
}
