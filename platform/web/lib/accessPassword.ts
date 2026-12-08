// Every new test needs an access password (students enter it before the
// questions open). This makes an easy-to-read one, e.g. "rt842692".
export function randomAccessPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz"; // no i, l, o — easy to mix up when read out
  const pick = (s: string) => s[Math.floor(Math.random() * s.length)];
  return pick(letters) + pick(letters) + String(Math.floor(100000 + Math.random() * 900000));
}
