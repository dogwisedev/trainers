// Pulse (the dashboard) is a preview: only the emails in PULSE_EMAILS (default alma@dogwiseacademy.com) can open it.
// Since Control (lib/access.ts): also anyone with Pulse ticked there, and the two owners.
export const pulseOk = (v: { email?: string; pages?: string[] } | null | undefined) => !!v && ((v.pages || []).includes("pulse") || canSeePulse(v.email));
export function canSeePulse(email: string | null | undefined): boolean {
  const allowed = (process.env.PULSE_EMAILS || "alma@dogwiseacademy.com").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !!email && allowed.includes(email.trim().toLowerCase());
}
