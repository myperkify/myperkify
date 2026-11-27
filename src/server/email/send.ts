import 'server-only';

type Email = { to: string; subject: string; text: string };

/**
 * Sends through Resend's HTTP API when RESEND_API_KEY is set. Without it (no domain yet),
 * development prints the email to the server log, and production refuses, so a code is never
 * silently lost.
 */
export async function sendEmail(email: Email): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === 'production' && process.env.VERCEL_ENV === 'production') {
      throw new Error('RESEND_API_KEY is not set, so email cannot be sent.');
    }
    console.info(`[email] to ${email.to}: ${email.subject}\n${email.text}`);
    return;
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? 'MyPerkify <codes@example.com>',
      to: email.to,
      subject: email.subject,
      text: email.text,
    }),
  });
  if (!response.ok) throw new Error(`Resend refused the email: ${response.status}`);
}
