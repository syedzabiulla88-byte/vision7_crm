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

// Mailbox providers that only exist on .com (plus the common .com slips). ".cm" and
// ".co" are real country endings, so they are only treated as slips on these names
// ("gmail.cm" is never right) and not on company domains.
const PROVIDERS = ["gmail", "hotmail", "yahoo", "outlook", "icloud"];
const PROVIDER_SLIPS = new Set(["cm", "co", "om", "con", "conm", "comm", "cmo", "ocm", "cim", "vom", "xom", "coom", "cpm", "clm", "comn", "comk"]);
// Endings that only ever appear as a slip for ".com" on any domain.
const COM_SLIPS = new Set(["con", "conm", "comm", "cmo", "ocm", "vom", "xom", "cim", "coom", "cpm", "clm", "comn", "comk"]);
// Frequent misspellings of the provider names themselves.
const NAME_TYPOS: Record<string, string> = {
  gmial: "gmail", gamil: "gmail", gnail: "gmail", gmai: "gmail", gmaill: "gmail", gmeil: "gmail", gmal: "gmail",
  hotmial: "hotmail", hotmal: "hotmail", hotmai: "hotmail", hotamil: "hotmail",
  yaho: "yahoo", yahooo: "yahoo", yhoo: "yahoo",
  outlok: "outlook", outloo: "outlook", outllook: "outlook",
  iclod: "icloud",
};

/** A corrected address when the input has an obvious slip, else null. */
export function suggestEmailFix(email: string): string | null {
  const e = String(email ?? "").trim();
  const at = e.lastIndexOf("@");
  if (at < 1) return null;
  const local = e.slice(0, at);
  const labels = e.slice(at + 1).toLowerCase().split(".");
  if (labels.length < 2) return null;
  const name = labels[0];
  const rest = labels.slice(1).join(".");
  if (NAME_TYPOS[name] && (rest === "com" || PROVIDER_SLIPS.has(rest))) return `${local}@${NAME_TYPOS[name]}.com`;
  if (PROVIDERS.includes(name) && PROVIDER_SLIPS.has(rest)) return `${local}@${name}.com`;
  const tld = labels[labels.length - 1];
  if (labels.length >= 2 && COM_SLIPS.has(tld)) return `${local}@${labels.slice(0, -1).join(".")}.com`;
  return null;
}

/** A short message when the address is filled in but malformed or mistyped, else null. Blank is fine. */
export function emailProblem(email: string | null | undefined): string | null {
  const e = String(email ?? "").trim();
  if (!e) return null;
  if (isValidEmail(e)) {
    const fix = suggestEmailFix(e);
    return fix ? `Looks mistyped. Did you mean ${fix}?` : null;
  }
  if (/[.\s]$/.test(e)) return "Email can't end with a full stop or space. Remove it.";
  if (!e.includes("@")) return "Email must contain an @ sign.";
  return "Enter a valid email address, like name@example.com.";
}
