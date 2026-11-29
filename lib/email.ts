/**
 * Strict email-format check for forms. A bad address typed on a contact or a
 * walk-in invoice is later copied onto invoices and rejected by Zoho Books as
 * "Invalid value passed for Email Address", which blocks the push days after the
 * fact. The server's own check is permissive (it accepts "name@gmail.com." with a
 * trailing full stop), so the forms catch the obvious slips up front.
 *
 * Rules: one "@"; a local part with no leading/trailing dot and no ".."; a domain
 * made of dot-separated labels of letters, digits and hyphens (a label never starts
 * or ends with a hyphen, and none is empty, so no trailing dot or "..") ending in
 * a letters-only TLD of 2+ characters.
 */
const LOCAL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
const TLD_RE = /^[A-Za-z]{2,}$/;

export function isValidEmail(email: string): boolean {
  const e = String(email ?? "").trim();
  if (!e || e.length > 254) return false;
  const at = e.indexOf("@");
  if (at < 1 || at !== e.lastIndexOf("@")) return false;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  if (local.length > 64 || !LOCAL_RE.test(local)) return false;
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  if (!labels.every((l) => LABEL_RE.test(l))) return false;
  return TLD_RE.test(labels[labels.length - 1]);
}

/** A short message when the address is filled in but malformed, else null. Blank is fine. */
export function emailProblem(email: string | null | undefined): string | null {
  const e = String(email ?? "").trim();
  if (!e) return null;
  if (isValidEmail(e)) return null;
  if (/[.\s]$/.test(e)) return "Email can't end with a full stop or space. Remove it.";
  if (!e.includes("@")) return "Email must contain an @ sign.";
  return "Enter a valid email address, like name@example.com.";
}
