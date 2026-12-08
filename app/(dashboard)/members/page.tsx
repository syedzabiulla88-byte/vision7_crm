"use client";

import { assignDateError, endDateError } from "@/lib/date-range";
import { orderMemberships, displayStatus } from "@/lib/current-membership";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { api, uploadFile } from "@/lib/api";
import { useAsync } from "@/components/hooks/use-async";
import { provisionAthleteForContact } from "@/lib/athlete-provision";
import { cn } from "@/lib/utils";
import { downloadCsv } from "@/lib/csv";
import { idExpiryStatus, toDateInputValue } from "@/lib/id-expiry";
import { GATEWAY_LABEL, payLinkGatewayFor } from "@/lib/pay-links";
import { NATIONALITY_OPTIONS } from "@/lib/nationalities";
import { useBiostarRelay, stableUserId, issueQrCredential } from "@/lib/biostar-relay";
import QRCode from "qrcode";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  addMonths,
  addDays,
  differenceInCalendarDays,
  isSameDay,
  isBefore,
  isSameMonth,
  startOfDay,
  format,
} from "date-fns";
import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Pagination } from "@/components/shared/pagination";
import { PermissionGate } from "@/components/shared/permission-gate";
import { usePermissions } from "@/components/hooks/use-permissions";
import { Button } from "@/components/ui/button";
import { DEPARTMENTS } from "@/app/(dashboard)/memberships/plans/plan-constants";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Plus,
  Minus,
  Search,
  Trash,
  SquarePen,
  Close,
  Users as UsersIcon,
  UsersMultiple,
  Share2,
  Clock,
  PlayCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Warning,
  Copy,
  Trophy,
  RefreshCw,
  Download,
} from "@/lib/icons";
import {
  InstallmentScheduleEditor,
  addIntervalStr,
  type InstallmentRow,
} from "../billing/invoices/_installment-schedule";

// ─── Domain constants (ported from site/src/app/admin/members/page.js) ──────────

// "EXPIRING" is a virtual filter, not a membership status: it asks the server for
// ACTIVE memberships ending within EXPIRY_WARN_DAYS (see below).
const STATUS_LIST = ["ALL", "ACTIVE", "EXPIRING", "PENDING", "EXPIRED", "SUSPENDED", "FROZEN", "CANCELLED"] as const;

const SORT_OPTIONS = [
  { value: "default", label: "Default (active first)" },
  { value: "name", label: "Name (A–Z)" },
  { value: "newest", label: "Newest membership" },
  { value: "oldest", label: "Oldest membership" },
  { value: "expiry", label: "Expiring soonest" },
];

const PAGE_SIZE = 20;

const LANGUAGE_OPTIONS = [
  { value: "ARABIC", label: "Arabic" },
  { value: "ENGLISH", label: "English" },
];

const CLIENT_GOAL_OPTIONS = [
  { value: "WEIGHT_LOSS", label: "Weight Loss" },
  { value: "MUSCLE_BUILDING", label: "Muscle Building" },
  { value: "IMPROVE_FITNESS", label: "Improve Fitness Level" },
  { value: "BETTER_SOCIAL_LIFE", label: "Better Social Life" },
  { value: "POST_INJURY_REHAB", label: "Post-Injury Rehabilitation" },
  { value: "IMPROVE_FLEXIBILITY", label: "Improve Flexibility" },
  { value: "EVENT_PREPARATION", label: "Event/Competition Preparation" },
  { value: "STRESS_RELIEF", label: "Stress Relief / Mental Wellbeing" },
];

const GENDER_OPTIONS = [
  { value: "MALE", label: "Male" },
  { value: "FEMALE", label: "Female" },
];

const POSITION_OPTIONS = [
  { value: "GOALKEEPER", label: "Goalkeeper" },
  { value: "DEFENDER", label: "Defender" },
  { value: "MIDFIELDER", label: "Midfielder" },
  { value: "FORWARD", label: "Forward" },
];

const ID_TYPE_OPTIONS = [
  { value: "NATIONAL_ID", label: "National ID" },
  { value: "IQAMA", label: "Iqama" },
  { value: "PASSPORT", label: "Passport" },
];

const LEISURE_INTERESTS = ["gym", "padel", "swim", "rooftop", "wellness", "nutrition"];

const FAMILY_ID_TYPES = ["NATIONAL_ID", "IQAMA", "PASSPORT"];

const RELATION_OPTIONS = [
  { value: "SPOUSE", label: "Spouse" },
  { value: "CHILD", label: "Child" },
  { value: "PARENT", label: "Parent" },
  { value: "SIBLING", label: "Sibling" },
  { value: "OTHER", label: "Other" },
];

const STATUS_OPTIONS = ["PENDING", "ACTIVE", "EXPIRED", "SUSPENDED", "CANCELLED"];

// ─── Small format helpers (no shared format lib in the CRM app yet) ─────────────

function formatSAR(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("en-SA", {
    style: "currency",
    currency: "SAR",
    maximumFractionDigits: 0,
  }).format(n);
}

function formatDate(value: unknown): string {
  if (!value) return "—";
  const d = new Date(value as string);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/** YYYY-MM-DD for <input type="date">. */
function toDateInput(value: unknown): string {
  return toDateInputValue(value as string | Date | null | undefined);
}

// ─── Row helpers ────────────────────────────────────────────────────────────────

type Membership = any;

/** Department + "joined" (membership start date) filters; empty string = not set. */
interface ExtraFilters {
  department: string;
  joinedFrom: string;
  joinedTo: string;
}
const NO_EXTRA: ExtraFilters = { department: "", joinedFrom: "", joinedTo: "" };

/** Query for /memberships/grouped from the Members page's filters — shared by the list and the CSV export. */
function groupedParams(f: {
  page: number;
  limit: number;
  search: string;
  status: string;
  side: "ALL" | "ACADEMY" | "LEISURE";
  trainer: string;
  plan: string;
  sort: string;
  gender: "ALL" | "MALE" | "FEMALE" | "UNSET";
  extra?: ExtraFilters;
}): Record<string, unknown> {
  const params: Record<string, unknown> = { page: f.page, limit: f.limit };
  const term = f.search.trim();
  if (term) params.search = term;
  if (f.status === "EXPIRING") params.expiringInDays = EXPIRY_WARN_DAYS;
  else if (f.status !== "ALL") params.status = f.status;
  if (f.side !== "ALL") params.type = f.side;
  if (f.trainer) params.trainerId = f.trainer;
  if (f.plan) params.planId = f.plan;
  if (f.sort !== "default") params.sort = f.sort;
  if (f.gender !== "ALL") params.gender = f.gender;
  if (f.extra?.department) params.department = f.extra.department;
  if (f.extra?.joinedFrom) params.joinedFrom = f.extra.joinedFrom;
  if (f.extra?.joinedTo) params.joinedTo = f.extra.joinedTo;
  return params;
}

function genderLabel(g: unknown): string {
  switch (g) {
    case "MALE":
      return "Male";
    case "FEMALE":
      return "Female";
    case "OTHER":
      return "Other";
    case "CONFLICT":
      return "Conflicting records";
    default:
      return "Not set";
  }
}

/** "2026-11-17" from an ISO timestamp; memberships store date-only values at UTC midnight. */
const csvDate = (v: unknown) => (v ? String(v).slice(0, 10) : "");

/**
 * A person row from api.memberships.listGrouped — one entry per human, with that
 * person's full membership objects nested under `memberships` (best-status-first).
 */
interface Person {
  key: string;
  name: string;
  /** MALE | FEMALE | OTHER | CONFLICT (records disagree) | null (not recorded). */
  gender?: string | null;
  email: string | null;
  phone: string | null;
  idNumber: string | null;
  idExpiry: string | null;
  avatar: string | null;
  contactId: string | null;
  contactType: "MEMBER" | "CUSTOMER" | "LEAD" | "FORMER" | null;
  athleteId: string | null;
  userId: string | null;
  isDependent?: boolean;
  memberships: Membership[];
  membershipCount: number;
  activeCount: number;
  primaryStatus: string | null;
  // Household / family-package fields (from api.memberships.listGrouped). When the
  // person is a family-package payer, their covered members are nested here and
  // hidden from the top level by the backend.
  isHousehold?: boolean;
  householdCount?: number;
  householdMembers?: Array<{
    name: string;
    contactId: string | null;
    athleteId: string | null;
    service: string | null;
    status: string;
    side: "ACADEMY" | "LEISURE";
  }>;
}

/**
 * A membership row carries a CRM contact id when the member exists in the CRM —
 * directly for leisure members, or via the linked athlete (backend resolves the
 * academy athlete's linked contact onto athlete.crmContactId) so family works for
 * every member, not just leisure.
 */
function contactIdOf(m: Membership): string | null {
  return (
    m?.crmContactId ||
    m?.crmContact?.id ||
    (m?.athlete as { crmContactId?: string } | undefined)?.crmContactId ||
    null
  );
}

/** Family linking is offered only to holders of a family-package plan. */
function hasFamilyPlan(p: Person): boolean {
  return (p.memberships || []).some(
    (m) => !!(m.plan as { isFamilyPlan?: boolean } | undefined)?.isFamilyPlan,
  );
}

/** Remaining-sessions readout + use/restore for session-pack memberships (1-2-1, PT). */
function SessionControl({
  m,
  onAdjust,
  busy,
}: {
  m: Membership;
  onAdjust: (m: Membership, delta: number) => void;
  busy?: boolean;
}) {
  const total = (m as { sessionsTotal?: number | null }).sessionsTotal;
  if (total == null) return null;
  const remaining = (m as { sessionsRemaining?: number | null }).sessionsRemaining ?? total;
  return (
    <div className="flex items-center gap-1 text-xs text-muted-foreground">
      <span>
        Sessions: <span className="font-medium text-foreground">{remaining}</span> / {total}
      </span>
      <Button
        variant="outline"
        size="icon-sm"
        className="h-5 w-5"
        disabled={busy || remaining <= 0}
        onClick={() => onAdjust(m, -1)}
        title="Use a session"
        aria-label="Use a session"
      >
        <Minus className="size-3" />
      </Button>
      <Button
        variant="outline"
        size="icon-sm"
        className="h-5 w-5"
        disabled={busy || remaining >= total}
        onClick={() => onAdjust(m, 1)}
        title="Restore a session"
        aria-label="Restore a session"
      >
        <Plus className="size-3" />
      </Button>
    </div>
  );
}

/** Best-available display name for a membership row. */
function displayName(m: Membership): string {
  if (m?.athlete) return `${m.athlete.firstName || ""} ${m.athlete.lastName || ""}`.trim();
  if (m?.crmContact) return `${m.crmContact.firstName || ""} ${m.crmContact.lastName || ""}`.trim();
  if (m?.user?.name) return m.user.name;
  return "";
}

function statusVariant(status: unknown): "default" | "secondary" | "destructive" | "outline" {
  const s = String(status || "").toUpperCase();
  switch (s) {
    case "ACTIVE":
      return "default";
    case "PENDING":
      return "secondary";
    case "EXPIRED":
    case "CANCELLED":
      return "destructive";
    case "FROZEN":
    case "SUSPENDED":
    default:
      return "outline";
  }
}

/** Memberships ending within this many days are highlighted in the members list. */
const EXPIRY_WARN_DAYS = 15;

/**
 * Whole calendar days left on an ACTIVE membership that ends within the
 * warning window (0 = today), or null when it isn't expiring soon. Pending,
 * frozen, expired and cancelled memberships are never flagged: a frozen end
 * date still moves on unfreeze, and the rest have nothing left to renew.
 */
function daysToExpiry(m: Membership | null | undefined): number | null {
  if (!m || String(m.status || "").toUpperCase() !== "ACTIVE" || !m.endDate) return null;
  const end = new Date(m.endDate as string);
  if (Number.isNaN(end.getTime())) return null;
  const left = differenceInCalendarDays(end, new Date());
  return left >= 0 && left <= EXPIRY_WARN_DAYS ? left : null;
}

function expiryLabel(left: number): string {
  return left === 0 ? "Today" : left === 1 ? "Tomorrow" : `in ${left} days`;
}

/** Expiry date; amber with a "in N days" chip when it falls in the warning window. */
function ExpiryDate({ m }: { m: Membership | null | undefined }) {
  if (!m) return <span className="text-muted-foreground">—</span>;
  const left = daysToExpiry(m);
  if (left === null) return <span>{formatDate(m.endDate)}</span>;
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="font-medium text-amber-600 dark:text-amber-400">{formatDate(m.endDate)}</span>
      <Badge
        variant="outline"
        className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
        title={`Ends ${formatDate(m.endDate)}`}
      >
        Expires {expiryLabel(left)}
      </Badge>
    </div>
  );
}

/** CRM classification badge — Member reads "active customer", everything else muted. */
function contactTypeBadge(
  type: Person["contactType"],
): { label: string; variant: "default" | "secondary" | "destructive" | "outline" } | null {
  switch (type) {
    case "MEMBER":
      return { label: "Member", variant: "default" };
    case "CUSTOMER":
      return { label: "Customer", variant: "secondary" };
    case "LEAD":
      return { label: "Lead", variant: "outline" };
    case "FORMER":
      return { label: "Former", variant: "destructive" };
    default:
      return null;
  }
}

/**
 * Small badge flagging an expired / soon-to-expire ID. Renders nothing when the
 * shared rule returns null (no date, or comfortably in the future). Red tone =
 * already expired, amber tone = expiring within 30 days.
 */
function IdExpiryBadge({ value }: { value?: string | Date | null }) {
  const status = idExpiryStatus(value);
  if (!status) return null;
  return (
    <Badge
      variant="outline"
      className={cn(
        status.tone === "red"
          ? "border-destructive/40 bg-destructive/10 text-destructive dark:bg-destructive/20"
          : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
      )}
      title={status.label}
    >
      {status.label}
    </Badge>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function MembersPage() {
  const router = useRouter();
  const { can } = usePermissions();
  const canEdit = can("members:edit");
  const canDelete = can("members:delete");
  const [loading, setLoading] = useState(true);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  // Deep links (e.g. the dashboard's expiry cards) pre-select a status chip via ?status=.
  const searchParams = useSearchParams();
  const urlStatus = (searchParams.get("status") || "").toUpperCase();
  const initialStatus = (STATUS_LIST as readonly string[]).includes(urlStatus) ? urlStatus : "ALL";
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
  const [typeFilter, setTypeFilter] = useState<"ALL" | "ACADEMY" | "LEISURE">("ALL");
  // UNSET = members whose gender was never recorded; kept as its own choice so
  // they don't silently vanish from both Male and Female.
  const [genderFilter, setGenderFilter] = useState<"ALL" | "MALE" | "FEMALE" | "UNSET">("ALL");
  const [trainerFilter, setTrainerFilter] = useState<string>("");
  // Plan / membership filter: shows only people holding a membership on that plan.
  const [planFilter, setPlanFilter] = useState<string>("");
  const [planList, setPlanList] = useState<any[]>([]);
  const [extra, setExtra] = useState<ExtraFilters>(NO_EXTRA);
  const [sortFilter, setSortFilter] = useState<string>(initialStatus === "EXPIRING" ? "expiry" : "newest");
  const [coaches, setCoaches] = useState<any[]>([]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<{
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    /** People per gender over everyone the other filters left (absent on an older backend). */
    genderCounts?: { all: number; male: number; female: number; unset: number };
  } | null>(null);
  // Which multi-membership person rows are expanded (keyed by Person.key).
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [showAssign, setShowAssign] = useState(false);
  // Pre-selected contact when arriving from a contact's "Convert to member" button
  // (Contacts route here for plan assignment via ?assign=<contactId>).
  const [assignContact, setAssignContact] = useState<{
    id: string; firstName: string; lastName: string; name: string;
    email?: string | null; phone?: string | null; type?: string | null; linkedAthleteId?: string | null;
  } | null>(null);
  useEffect(() => {
    const cid = searchParams.get("assign");
    if (!cid) return;
    let cancelled = false;
    (async () => {
      try {
        const c = (await api.crm.get(cid)) as any;
        if (!cancelled && c?.id) {
          setAssignContact({
            id: c.id,
            firstName: c.firstName || "",
            lastName: c.lastName || "",
            name: `${c.firstName || ""} ${c.lastName || ""}`.trim() || "Member",
            email: c.email,
            phone: c.phone,
            type: c.type,
            linkedAthleteId: c.linkedAthleteId,
          });
          setShowAssign(true);
        }
      } catch {
        /* ignore — fall back to manual search */
      } finally {
        router.replace("/members"); // drop the param so refresh/back doesn't reopen
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams, router]);
  const [showAddMember, setShowAddMember] = useState(false);
  const [editing, setEditing] = useState<Membership | null>(null);
  const [familyMembership, setFamilyMembership] = useState<Membership | null>(null);
  const [familyContactId, setFamilyContactId] = useState<string | null>(null);
  // The family-package (anchor) membership id — covered members link to this.
  const [familyAnchorMembershipId, setFamilyAnchorMembershipId] = useState<string | null>(null);
  const [familyBusy, setFamilyBusy] = useState<string | null>(null);
  const [sessionBusy, setSessionBusy] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Membership | null>(null);
  const [freezeTarget, setFreezeTarget] = useState<Membership | null>(null);
  const [unfreezeTarget, setUnfreezeTarget] = useState<Membership | null>(null);
  const [freezeHistory, setFreezeHistory] = useState<Membership | null>(null);
  const [esaTarget, setEsaTarget] = useState<{ kind: "contact" | "athlete"; id: string; name: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const toggleExpand = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Server-side, person-grouped fetch. listGrouped returns ONE entry per human
  // with their memberships nested, and applies search / status / side filters +
  // person-level pagination server-side — so there is no client-side filtering.
  const load = useCallback(
    async (
      search = "",
      pageArg = 1,
      status = "ALL",
      side: "ALL" | "ACADEMY" | "LEISURE" = "ALL",
      trainer = "",
      plan = "",
      sort = "default",
      gender: "ALL" | "MALE" | "FEMALE" | "UNSET" = "ALL",
      more: ExtraFilters = NO_EXTRA,
    ) => {
      setLoading(true);
      setError(null);
      try {
        const params = groupedParams({ page: pageArg, limit: PAGE_SIZE, search, status, side, trainer, plan, sort, gender, extra: more });
        const result = await api.memberships.listGrouped(params);
        const rows: Person[] = Array.isArray(result) ? result : result?.data || [];
        setPeople(rows);
        setMeta(Array.isArray(result) ? null : result?.meta ?? null);
      } catch (err: any) {
        setError(err?.message || "Failed to load members");
        toast.error(err?.message || "Failed to load members");
      } finally {
        setLoading(false);
        setInitialLoaded(true);
      }
    },
    [],
  );

  // Debounce the search term (~300ms) and re-query the server when search, page,
  // status, side or trainer changes — all filtering happens server-side now.
  useEffect(() => {
    const t = setTimeout(
      () => load(query, page, statusFilter, typeFilter, trainerFilter, planFilter, sortFilter, genderFilter, extra),
      300,
    );
    return () => clearTimeout(t);
  }, [query, page, statusFilter, typeFilter, trainerFilter, planFilter, sortFilter, genderFilter, extra, load]);

  // Trainer pool for the trainer filter — loaded once. Every active staff
  // member, not just the Coach role: the club's trainers include gym trainers,
  // physio, managers and reception, most of whom hold other roles. Uses the
  // low-privilege staff directory (not the admin-gated /users list) so any staff
  // member can populate this filter, not just users:view holders.
  useEffect(() => {
    api.users
      .directory()
      .then((res: any) => {
        const rows = Array.isArray(res) ? res : res?.data || [];
        setCoaches(rows);
      })
      .catch(() => setCoaches([]));
  }, []);

  // Plan pool for the plan filter — loaded once, alphabetical.
  useEffect(() => {
    api.plans
      .list({ limit: 1000 })
      .then((res: any) => {
        const rows = Array.isArray(res) ? res : res?.data || [];
        setPlanList(
          [...rows].sort((a: any, b: any) => String(a.name || "").localeCompare(String(b.name || ""))),
        );
      })
      .catch(() => setPlanList([]));
  }, []);

  // Re-query keeping the current filters + page so the list doesn't reset after
  // create / edit / freeze actions.
  const reload = useCallback(
    () => load(query, page, statusFilter, typeFilter, trainerFilter, planFilter, sortFilter, genderFilter, extra),
    [load, query, page, statusFilter, typeFilter, trainerFilter, planFilter, sortFilter, genderFilter, extra],
  );

  const memberLabel = (m: Membership) => displayName(m) || "this membership";

  // Open the family dialog for a person. Leisure/linked members already have a
  // contact anchor; pure academy athletes get one provisioned on demand so family
  // linking works for them too (FamilyMember is anchored on a CrmContact).
  const openFamily = async (person: Person, membership: Membership) => {
    let cid = person.contactId || contactIdOf(membership);
    if (!cid && person.athleteId) {
      setFamilyBusy(person.athleteId);
      try {
        const res = (await api.athletes.ensureContact(person.athleteId)) as { id?: string; data?: { id?: string } };
        cid = res?.id || res?.data?.id || null;
      } catch {
        setFamilyBusy(null);
        toast.error("Couldn't prepare family linking for this member");
        return;
      }
      setFamilyBusy(null);
    }
    if (!cid) {
      toast.error("This member has no contact to link family to");
      return;
    }
    // The covered members anchor on the person's family-package membership.
    const anchor =
      (person.memberships || []).find(
        (m) => !!(m.plan as { isFamilyPlan?: boolean } | undefined)?.isFamilyPlan,
      ) || membership;
    setFamilyContactId(cid);
    setFamilyMembership(membership);
    setFamilyAnchorMembershipId(anchor?.id || null);
  };

  // Use / restore a session on a pack membership, then refresh.
  const adjustSession = async (m: Membership, delta: number) => {
    setSessionBusy(m.id);
    try {
      await api.memberships.useSession(m.id, delta);
      reload();
    } catch {
      toast.error("Couldn't update sessions");
    } finally {
      setSessionBusy(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setActionBusy(true);
    try {
      await api.memberships.delete(deleteTarget.id);
      toast.success(`Deleted membership for ${memberLabel(deleteTarget)}`);
      setDeleteTarget(null);
      await reload();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete membership");
    } finally {
      setActionBusy(false);
    }
  };

  const confirmUnfreeze = async () => {
    if (!unfreezeTarget) return;
    setActionBusy(true);
    try {
      const res = await api.memberships.unfreeze(unfreezeTarget.id);
      const refunded = Number(res?.refundedDays) || 0;
      toast.success(
        `Unfroze ${memberLabel(unfreezeTarget)}'s membership` +
          (refunded > 0 ? ` — ${refunded} unused day${refunded === 1 ? "" : "s"} refunded` : ""),
      );
      setUnfreezeTarget(null);
      await reload();
    } catch (err: any) {
      toast.error(err?.message || "Failed to unfreeze membership");
    } finally {
      setActionBusy(false);
    }
  };

  // Download EVERY membership matching the filters currently on screen (Side, status,
  // search, trainer, gender), not just the visible page — one row per membership, with
  // the person's details and gender repeated on each of their rows.
  const [exporting, setExporting] = useState(false);
  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const all: Person[] = [];
      for (let pg = 1; pg <= 20; pg++) {
        const result = await api.memberships.listGrouped(
          groupedParams({
            page: pg,
            limit: 500,
            search: query,
            status: statusFilter,
            side: typeFilter,
            trainer: trainerFilter,
            plan: planFilter,
            sort: sortFilter,
            gender: genderFilter,
            extra,
          }),
        );
        const batch: Person[] = Array.isArray(result) ? result : result?.data || [];
        all.push(...batch);
        const totalPages = Array.isArray(result) ? 1 : Number(result?.meta?.totalPages) || 1;
        if (pg >= totalPages || batch.length === 0) break;
      }
      const rows = all.flatMap((p) =>
        (p.memberships?.length ? p.memberships : [null]).map((m: Membership | null) => ({
          name: p.name || "",
          phone: p.phone || "",
          email: p.email || "",
          gender: genderLabel(p.gender),
          side: m ? (m.athleteId ? "Academy" : "Leisure") : "",
          plan: m?.plan?.name || "",
          status: m?.status || "",
          startDate: csvDate(m?.startDate),
          endDate: csvDate(m?.endDate),
          trainer: m?.trainerName || "",
        })),
      );
      if (!rows.length) {
        toast.info("Nothing to export");
        return;
      }
      const tag = [
        typeFilter !== "ALL" ? typeFilter.toLowerCase() : "",
        genderFilter !== "ALL" ? (genderFilter === "UNSET" ? "gender-not-set" : genderFilter.toLowerCase()) : "",
        statusFilter !== "ALL" ? statusFilter.toLowerCase() : "",
        extra.department ? extra.department.toLowerCase().replace(/\s+/g, "-") : "",
        extra.joinedFrom || extra.joinedTo ? `joined-${extra.joinedFrom || "start"}-to-${extra.joinedTo || "today"}` : "",
      ].filter(Boolean);
      downloadCsv(`members${tag.length ? "-" + tag.join("-") : ""}-${new Date().toISOString().slice(0, 10)}.csv`, rows);
      toast.success(`Exported ${rows.length} membership row${rows.length === 1 ? "" : "s"} for ${all.length} ${all.length === 1 ? "person" : "people"}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members"
        description="Active, pending and expired memberships across both academy and leisure. Add a new member (academy athlete or leisure customer) and assign a plan."
        onRefresh={reload}
        actions={
          <>
            <Button variant="outline" onClick={handleExportCsv} disabled={exporting || loading}>
              <Download />
              {exporting ? "Exporting…" : "Export CSV"}
            </Button>
            <PermissionGate permission="members:create">
              <Button variant="outline" onClick={() => setShowAddMember(true)}>
                <Plus />
                New Member
              </Button>
            </PermissionGate>
            <PermissionGate permission="memberships:allocate">
              <Button onClick={() => setShowAssign(true)}>
                <Plus />
                Assign Membership
              </Button>
            </PermissionGate>
          </>
        }
      />

      {/* Type filter (academy vs leisure) + trainer filter */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Side</span>
        {(
          [
            { v: "ALL", label: "All" },
            { v: "ACADEMY", label: "Academy" },
            { v: "LEISURE", label: "Leisure" },
          ] as const
        ).map((t) => (
          <Button
            key={t.v}
            size="sm"
            variant={typeFilter === t.v ? "default" : "outline"}
            onClick={() => {
              setTypeFilter(t.v);
              setPage(1);
            }}
          >
            {t.label}
          </Button>
        ))}
        <span className="ml-3 mr-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Gender</span>
        {(
          [
            { v: "ALL", label: "All" },
            { v: "MALE", label: "Male" },
            { v: "FEMALE", label: "Female" },
            { v: "UNSET", label: "Not set" },
          ] as const
        ).map((g) => {
          const counts = meta?.genderCounts;
          const n = counts
            ? { ALL: counts.all, MALE: counts.male, FEMALE: counts.female, UNSET: counts.unset }[g.v]
            : undefined;
          return (
          <Button
            key={g.v}
            size="sm"
            variant={genderFilter === g.v ? "default" : "outline"}
            onClick={() => {
              setGenderFilter(g.v);
              setPage(1);
            }}
            aria-pressed={genderFilter === g.v}
            title={g.v === "UNSET" ? "Members with no gender recorded yet" : undefined}
          >
            {g.label}
            {n !== undefined && (
              <span className="ml-1.5 tabular-nums opacity-70" data-testid={`gender-count-${g.v}`}>
                {n}
              </span>
            )}
          </Button>
          );
        })}
        <div className="md:ml-auto md:w-64">
          <ComboField
            value={planFilter}
            onChange={(v) => {
              setPlanFilter(v);
              setPage(1);
            }}
            options={[
              { value: "", label: "All plans" },
              ...planList.map((pl) => ({ value: pl.id, label: pl.name || "(unnamed plan)" })),
            ]}
            placeholder="All plans"
          />
        </div>
        <div className="md:w-56">
          <ComboField
            value={trainerFilter}
            onChange={(v) => {
              setTrainerFilter(v);
              setPage(1);
            }}
            options={[
              { value: "", label: "All trainers" },
              ...coaches.map((c) => ({
                value: c.id,
                label: c.name || c.email || "(unnamed)",
              })),
            ]}
            placeholder="All trainers"
          />
        </div>
        <div className="md:w-48">
          <Select
            items={SORT_OPTIONS}
            value={sortFilter}
            onValueChange={(v) => {
              setSortFilter(v ?? "default");
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full" aria-label="Sort members">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Department + joined (membership start date) filters */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end">
        <div className="md:w-52">
          <Label className="mb-1.5 block text-xs text-muted-foreground">Department</Label>
          <Select
            items={[{ value: "ALL", label: "All departments" }, ...DEPARTMENTS.map((d) => ({ value: d, label: d }))]}
            value={extra.department || "ALL"}
            onValueChange={(v) => {
              setExtra((e) => ({ ...e, department: !v || v === "ALL" ? "" : v }));
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full" aria-label="Filter by department">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All departments</SelectItem>
              {DEPARTMENTS.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="joined-from" className="mb-1.5 block text-xs text-muted-foreground">
            Joined from
          </Label>
          <Input
            id="joined-from"
            type="date"
            value={extra.joinedFrom}
            max={extra.joinedTo || undefined}
            onChange={(e) => {
              setExtra((x) => ({ ...x, joinedFrom: e.target.value }));
              setPage(1);
            }}
            className="w-full md:w-44"
          />
        </div>
        <div>
          <Label htmlFor="joined-to" className="mb-1.5 block text-xs text-muted-foreground">
            Joined to
          </Label>
          <Input
            id="joined-to"
            type="date"
            value={extra.joinedTo}
            min={extra.joinedFrom || undefined}
            onChange={(e) => {
              setExtra((x) => ({ ...x, joinedTo: e.target.value }));
              setPage(1);
            }}
            className="w-full md:w-44"
          />
        </div>
        {(extra.department || extra.joinedFrom || extra.joinedTo) && (
          <Button
            variant="ghost"
            onClick={() => {
              setExtra(NO_EXTRA);
              setPage(1);
            }}
          >
            Clear
          </Button>
        )}
        <p className="text-xs text-muted-foreground md:ml-auto md:max-w-xs">
          &quot;Joined&quot; is the membership start date, so renewals count.
        </p>
      </div>

      {/* Status filter + search */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center">
        <div className="flex flex-wrap gap-2">
          {STATUS_LIST.map((s) => (
            <Button
              key={s}
              size="sm"
              variant={statusFilter === s ? "default" : "outline"}
              className={
                s === "EXPIRING" && statusFilter !== s
                  ? "border-amber-500/50 text-amber-700 dark:text-amber-300"
                  : undefined
              }
              onClick={() => {
                setStatusFilter(s);
                // A renewals worklist reads best soonest-first; undo that when leaving.
                if (s === "EXPIRING") setSortFilter("expiry");
                else if (sortFilter === "expiry") setSortFilter("newest");
                setPage(1);
              }}
            >
              {s === "EXPIRING" ? `Expiring in ${EXPIRY_WARN_DAYS} days` : s}
            </Button>
          ))}
        </div>
        <div className="relative md:ml-auto md:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name, phone or ID"
            className="pl-9"
            aria-label="Search members"
          />
        </div>
      </div>

      {/* Table — one row per PERSON; people with several memberships expand to
          show each membership (academy + leisure, renewals, pending) in place. */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead>Plan / membership</TableHead>
              <TableHead className="whitespace-nowrap">Start date</TableHead>
              <TableHead className="whitespace-nowrap">Expires</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                  Loading members…
                </TableCell>
              </TableRow>
            ) : error ? (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <p className="text-destructive">{error}</p>
                    <Button variant="outline" size="sm" onClick={reload}>
                      Retry
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : people.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center">
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <UsersMultiple className="h-8 w-8 opacity-40" />
                    <p>
                      {query.trim()
                        ? "No members match your search."
                        : "No members match your filters."}
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              people.map((p) => {
                // The row shows the membership they are in NOW (with the end date after
                // any freeze), not a future-dated renewal.
                const memberships = orderMemberships(p.memberships ?? []);
                const primary = memberships[0];
                const multi = p.membershipCount > 1;
                const householdMembers = p.householdMembers ?? [];
                const hasHousehold = !!p.isHousehold && householdMembers.length > 0;
                // A row expands if it has several memberships OR a covered household.
                const expandable = multi || hasHousehold;
                const isOpen = expanded.has(p.key);
                const typeBadge = contactTypeBadge(p.contactType);
                const primaryFrozen =
                  String(primary?.status || "").toUpperCase() === "FROZEN";
                // Soonest-ending ACTIVE membership inside the warning window. The
                // row shows the primary membership's dates, so a non-primary one
                // that is about to lapse is surfaced separately.
                const soonest = memberships
                  .map((m) => ({ m, left: daysToExpiry(m) }))
                  .filter((x): x is { m: Membership; left: number } => x.left !== null)
                  .sort((a, b) => a.left - b.left)[0];
                const otherSoon = soonest && soonest.m.id !== primary?.id ? soonest : null;
                return (
                  <Fragment key={p.key}>
                    <TableRow className={soonest ? "bg-amber-500/5" : undefined}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          {expandable ? (
                            <button
                              type="button"
                              onClick={() => toggleExpand(p.key)}
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              aria-label={isOpen ? "Collapse details" : "Expand details"}
                              aria-expanded={isOpen}
                            >
                              {isOpen ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                          ) : (
                            <span className="w-5 shrink-0" />
                          )}
                          <Avatar className="h-8 w-8">
                            <AvatarFallback>{(p.name.charAt(0) || "?").toUpperCase()}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate font-medium">{p.name || "—"}</p>
                              {typeBadge && (
                                <Badge variant={typeBadge.variant}>{typeBadge.label}</Badge>
                              )}
                              {p.isHousehold && (
                                <Badge variant="secondary" title="Family package">
                                  {"\u{1F468}‍\u{1F469}‍\u{1F466}"} Family
                                  {(p.householdCount ?? p.householdMembers?.length ?? 0) > 0
                                    ? ` · ${p.householdCount ?? p.householdMembers?.length}`
                                    : ""}
                                </Badge>
                              )}
                            </div>
                            {p.email && (
                              <p className="truncate text-xs text-muted-foreground">{p.email}</p>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="min-w-0 space-y-0.5 text-xs text-muted-foreground">
                          <p className="truncate">{p.phone || "—"}</p>
                          {p.idNumber && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate font-mono">ID {p.idNumber}</p>
                              <IdExpiryBadge value={p.idExpiry} />
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {multi ? (
                          <button
                            type="button"
                            onClick={() => toggleExpand(p.key)}
                            className="text-left"
                          >
                            <span className="font-medium">{primary?.plan?.name || "—"}</span>
                            <span className="ml-1 text-xs text-muted-foreground">
                              +{p.membershipCount - 1} more
                            </span>
                          </button>
                        ) : (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span>{primary?.plan?.name || "—"}</span>
                              {primary && (
                                <Badge variant={statusVariant(displayStatus(primary))}>
                                  {displayStatus(primary) || "—"}
                                </Badge>
                              )}
                            </div>
                            {primary?.trainerName && (
                              <p className="text-xs text-muted-foreground">PT: {primary.trainerName}</p>
                            )}
                            {primary && (
                              <SessionControl m={primary} onAdjust={adjustSession} busy={sessionBusy === primary.id} />
                            )}
                            {primary && <FreezeSummary m={primary} onOpen={() => setFreezeHistory(primary)} />}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {primary?.startDate ? formatDate(primary.startDate) : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        <ExpiryDate m={primary} />
                        {otherSoon && (
                          <p className="mt-1 max-w-[11rem] truncate text-xs text-amber-600 dark:text-amber-400">
                            {otherSoon.m.plan?.name || "Another plan"} · expires {expiryLabel(otherSoon.left)}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(primary ? displayStatus(primary) : p.primaryStatus)}>
                          {(primary ? displayStatus(primary) : p.primaryStatus) || "—"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          {p.contactId && (
                            <Button
                              variant="outline"
                              size="icon-sm"
                              render={<Link href={`/crm/${p.contactId}`} />}
                              title="Open in CRM"
                              aria-label="Open in CRM"
                            >
                              <Share2 />
                            </Button>
                          )}
                          {(p.contactId || p.athleteId) &&
                            memberships.some((m: any) => m.plan?.esaEnabled) && (
                              <Button
                                variant="outline"
                                size="icon-sm"
                                onClick={() =>
                                  setEsaTarget({
                                    kind: p.contactId ? "contact" : "athlete",
                                    id: (p.contactId || p.athleteId) as string,
                                    name: p.name || "Member",
                                  })
                                }
                                title="ESA arena"
                                aria-label="ESA arena"
                              >
                                <Trophy />
                              </Button>
                            )}
                          {hasFamilyPlan(p) && (p.contactId || p.athleteId) && primary && !p.isDependent && (
                            <Button
                              variant="outline"
                              size="icon-sm"
                              onClick={() => openFamily(p, primary)}
                              disabled={!!familyBusy && familyBusy === p.athleteId}
                              title="Family members"
                              aria-label="Family members"
                            >
                              <UsersIcon />
                            </Button>
                          )}
                          {/* Single-membership people get inline membership actions;
                              for multi they live in the expanded sub-rows. */}
                          {!multi && primary && (
                            <>
                              {canEdit &&
                                (primaryFrozen ? (
                                  <Button
                                    variant="outline"
                                    size="icon-sm"
                                    onClick={() => setUnfreezeTarget(primary)}
                                    title="Unfreeze membership"
                                    aria-label="Unfreeze membership"
                                  >
                                    <PlayCircle />
                                  </Button>
                                ) : (
                                  <Button
                                    variant="outline"
                                    size="icon-sm"
                                    onClick={() => setFreezeTarget(primary)}
                                    title="Freeze membership"
                                    aria-label="Freeze membership"
                                  >
                                    <Clock />
                                  </Button>
                                ))}
                              {canEdit && (
                                <Button
                                  variant="outline"
                                  size="icon-sm"
                                  onClick={() => setEditing(primary)}
                                  title="Edit"
                                  aria-label="Edit membership"
                                >
                                  <SquarePen />
                                </Button>
                              )}
                              {canDelete && (
                                <Button
                                  variant="destructive"
                                  size="icon-sm"
                                  onClick={() => setDeleteTarget(primary)}
                                  title="Delete"
                                  aria-label="Delete membership"
                                >
                                  <Trash />
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>

                    {/* Expanded sub-rows — one line per membership, with that
                        membership's own status + dates + per-membership actions. */}
                    {multi &&
                      isOpen &&
                      memberships.map((m) => {
                        const subFrozen = String(m.status || "").toUpperCase() === "FROZEN";
                        return (
                          <TableRow key={m.id} className="bg-muted/30">
                            <TableCell />
                            <TableCell colSpan={2}>
                              <div className="flex flex-wrap items-center gap-2 pl-7">
                                <span className="text-sm font-medium">{m.plan?.name || "—"}</span>
                                <Badge variant={statusVariant(displayStatus(m))}>{displayStatus(m) || "—"}</Badge>
                                {m.trainerName && (
                                  <span className="text-xs text-muted-foreground">PT: {m.trainerName}</span>
                                )}
                                <SessionControl m={m} onAdjust={adjustSession} busy={sessionBusy === m.id} />
                                <FreezeSummary m={m} onOpen={() => setFreezeHistory(m)} />
                              </div>
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-sm">
                              {formatDate(m.startDate)}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-sm">
                              <ExpiryDate m={m} />
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {formatSAR(m.price ?? m.plan?.price)}
                            </TableCell>
                            <TableCell>
                              <div className="flex justify-end gap-1">
                                {canEdit &&
                                  (subFrozen ? (
                                    <Button
                                      variant="outline"
                                      size="icon-sm"
                                      onClick={() => setUnfreezeTarget(m)}
                                      title="Unfreeze membership"
                                      aria-label="Unfreeze membership"
                                    >
                                      <PlayCircle />
                                    </Button>
                                  ) : (
                                    <Button
                                      variant="outline"
                                      size="icon-sm"
                                      onClick={() => setFreezeTarget(m)}
                                      title="Freeze membership"
                                      aria-label="Freeze membership"
                                    >
                                      <Clock />
                                    </Button>
                                  ))}
                                {canEdit && (
                                  <Button
                                    variant="outline"
                                    size="icon-sm"
                                    onClick={() => setEditing(m)}
                                    title="Edit"
                                    aria-label="Edit membership"
                                  >
                                    <SquarePen />
                                  </Button>
                                )}
                                {canDelete && (
                                  <Button
                                    variant="destructive"
                                    size="icon-sm"
                                    onClick={() => setDeleteTarget(m)}
                                    title="Delete"
                                    aria-label="Delete membership"
                                  >
                                    <Trash />
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}

                    {/* Household sub-rows — members covered by this person's family
                        package. Each is a free, linked membership; shown read-only
                        here (managed via the Family dialog). */}
                    {hasHousehold && isOpen && (
                      <>
                        <TableRow className="bg-muted/30">
                          <TableCell />
                          <TableCell colSpan={6}>
                            <p className="pl-7 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                              Covered by family package ({householdMembers.length})
                            </p>
                          </TableCell>
                        </TableRow>
                        {householdMembers.map((hm, i) => (
                          <TableRow key={`${p.key}-hh-${i}`} className="bg-muted/30">
                            <TableCell />
                            <TableCell colSpan={5}>
                              <div className="flex flex-wrap items-center gap-2 pl-7">
                                <span className="text-sm font-medium">{hm.name || "—"}</span>
                                <span className="text-xs text-muted-foreground">
                                  {hm.service || "—"}
                                </span>
                                <Badge variant={statusVariant(hm.status)}>
                                  {hm.status || "—"}
                                </Badge>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline">
                                {hm.side === "ACADEMY" ? "Academy" : "Leisure"}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </>
                    )}
                  </Fragment>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={meta?.total ?? people.length}
        totalPages={meta?.totalPages ?? 1}
        onPageChange={setPage}
      />

      {/* Dialogs */}
      {showAssign && (
        <AssignMembershipDialog
          initialContact={assignContact}
          onClose={() => {
            setShowAssign(false);
            setAssignContact(null);
          }}
          onCreated={() => {
            setShowAssign(false);
            setAssignContact(null);
            reload();
          }}
        />
      )}

      {showAddMember && (
        <NewMemberDialog
          onClose={() => setShowAddMember(false)}
          onCreated={(result) => {
            setShowAddMember(false);
            if (result?.type === "LEISURE" && result.email) {
              // Leisure members live in CRM (no athlete record). Send admin
              // there so they can see + tag + assign a plan in context.
              router.push(`/crm?q=${encodeURIComponent(result.email)}`);
            } else {
              reload();
            }
          }}
        />
      )}

      {editing && (
        <EditMembershipDialog
          membership={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}

      {familyMembership && familyContactId && familyAnchorMembershipId && (
        <FamilyMembersDialog
          contactId={familyContactId}
          membershipId={familyMembership.id}
          anchorMembershipId={familyAnchorMembershipId}
          memberName={displayName(familyMembership) || familyMembership.plan?.name || "this member"}
          onChanged={reload}
          onClose={() => {
            setFamilyMembership(null);
            setFamilyContactId(null);
            setFamilyAnchorMembershipId(null);
          }}
        />
      )}

      {/* Freeze — replaces window.prompt with a proper dialog */}
      {freezeTarget && (
        <FreezeDialog
          membership={freezeTarget}
          memberName={memberLabel(freezeTarget)}
          onClose={() => setFreezeTarget(null)}
          onFrozen={() => {
            setFreezeTarget(null);
            reload();
          }}
        />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete membership"
        description={`Delete membership for ${deleteTarget ? memberLabel(deleteTarget) : ""}? This cannot be undone.`}
        confirmLabel="Delete"
        variant="destructive"
        loading={actionBusy}
        onConfirm={confirmDelete}
      />

      {esaTarget && (
        <EsaDialog
          kind={esaTarget.kind}
          id={esaTarget.id}
          name={esaTarget.name}
          onClose={() => setEsaTarget(null)}
        />
      )}

      {freezeHistory && (
        <FreezeHistoryDialog
          membership={freezeHistory}
          memberName={memberLabel(freezeHistory)}
          canEdit={canEdit}
          onClose={() => setFreezeHistory(null)}
          onSaved={(updated) => {
            // Keep the dialog open on the corrected membership and refresh the list behind it.
            setFreezeHistory((prev: Membership | null) => (prev ? { ...prev, ...updated } : prev));
            reload();
          }}
        />
      )}

      <ConfirmDialog
        open={!!unfreezeTarget}
        onOpenChange={(o) => !o && setUnfreezeTarget(null)}
        title="Unfreeze membership"
        description={
          unfreezeTarget
            ? (() => {
                const pv = unfreezePreview(unfreezeTarget);
                return (
                  `Unfreeze ${memberLabel(unfreezeTarget)}'s membership and reactivate it?` +
                  (pv.refund > 0
                    ? ` ${pv.refund} unused freeze day${pv.refund === 1 ? "" : "s"} will be refunded` +
                      (pv.newEnd ? ` — the end date moves back to ${formatDate(pv.newEnd)}.` : ".")
                    : " The freeze period has already been used in full, so no days are refunded.")
                );
              })()
            : ""
        }
        confirmLabel="Unfreeze"
        loading={actionBusy}
        onConfirm={confirmUnfreeze}
      />
    </div>
  );
}

// ─── Shared field wrapper ────────────────────────────────────────────────────────

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

// ─── New Member dialog ───────────────────────────────────────────────────────────

interface NewMemberForm {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  gender: string;
  nationality: string;
  dob: string;
  position: string;
  jerseyNumber: string;
  idType: string;
  idNumber: string;
  idExpiry: string;
  idDocumentUrl: string;
  passportNumber: string;
  passportDocumentUrl: string;
  interests: string[];
  notes: string;
  clientGoal: string;
  preferredLanguage: string;
  planId: string;
  startDate: string;
  endDate: string;
  billingMode: "now" | "deposit" | "later" | "invoice" | "tabby" | "tamara" | "manual";
  depositAmount: string;
  discountPercent: string;
  paymentMethod: string;
  paymentReference: string;
  bnplProvider: "tabby" | "tamara";
}

const EMPTY_NEW_MEMBER: NewMemberForm = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  gender: "",
  nationality: "",
  dob: "",
  position: "MIDFIELDER",
  jerseyNumber: "0",
  idType: "NATIONAL_ID",
  idNumber: "",
  idExpiry: "",
  idDocumentUrl: "",
  passportNumber: "",
  passportDocumentUrl: "",
  interests: [],
  notes: "",
  clientGoal: "",
  preferredLanguage: "",
  planId: "",
  startDate: toDateInput(new Date()),
  endDate: "",
  billingMode: "now",
  depositAmount: "",
  discountPercent: "",
  paymentMethod: "cash",
  paymentReference: "",
  bnplProvider: "tabby",
};

function NewMemberDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (result: { type: "ACADEMY" | "LEISURE"; email: string }) => void;
}) {
  const [memberType, setMemberType] = useState<"ACADEMY" | "LEISURE">("ACADEMY");
  const [form, setForm] = useState<NewMemberForm>(EMPTY_NEW_MEMBER);
  const [uploads, setUploads] = useState({ id: false, passport: false });
  const [saving, setSaving] = useState(false);
  const [plans, setPlans] = useState<any[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  // Gateway availability — disables Tabby/Tamara when keys aren't configured.
  const [providers, setProviders] = useState<
    Array<{ provider: "tabby" | "tamara" | "telr"; enabled: boolean }>
  >([]);
  // Pay-link returned by assign for tabby/tamara — shown with a Copy button.
  const [payLink, setPayLink] = useState<{ url: string; provider: string } | null>(null);
  // Extra plans billed on the SAME invoice (multi-plan assignment). The primary
  // plan stays form.planId; each extra becomes its own membership server-side.
  const [extraPlanIds, setExtraPlanIds] = useState<string[]>([]);
  // Sales rep credited with the sale (lands on the invoice; drives the report).
  const [salesUserId, setSalesUserId] = useState("");
  const [staff, setStaff] = useState<any[]>([]);
  useEffect(() => {
    api.users
      .list({ limit: 200 })
      .then((res: any) => setStaff(Array.isArray(res) ? res : res?.data || []))
      .catch(() => setStaff([]));
  }, []);

  const set = <K extends keyof NewMemberForm>(k: K, v: NewMemberForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  // Load plans once so a real plan can be attached at member creation.
  useEffect(() => {
    api.plans
      .list({ limit: 1000, isActive: true })
      .then((res: any) => setPlans(Array.isArray(res) ? res : res?.data || []))
      .catch(() => setPlans([]))
      .finally(() => setPlansLoading(false));
  }, []);

  // Which BNPL gateways are configured.
  useEffect(() => {
    api.payments
      .providers()
      .then((res) => setProviders(Array.isArray(res) ? res : []))
      .catch(() => setProviders([]));
  }, []);

  // Offer the relevant plans for the chosen side: academy plans for athletes,
  // leisure / personal-training plans for leisure members (fall back to all if
  // a plan has no type set).
  const planOptions = useMemo(() => {
    const visible = plans.filter((p) => {
      const t = String(p.type || "").toUpperCase();
      if (!t) return true;
      return memberType === "ACADEMY" ? t === "ACADEMY" : t !== "ACADEMY";
    });
    return visible.map((p) => ({
      value: p.id,
      label: `${p.name}${p.price != null ? ` — ${formatSAR(p.price)}` : ""}`,
    }));
  }, [plans, memberType]);

  // Clear a selected plan that isn't valid for the current side.
  useEffect(() => {
    if (form.planId && !planOptions.some((o) => o.value === form.planId)) {
      setForm((f) => ({ ...f, planId: "" }));
    }
  }, [planOptions, form.planId]);

  const newMemberDateError = form.planId
    ? assignDateError(form.startDate, form.endDate, [form.planId, ...extraPlanIds].map((id) => plans.find((p) => p.id === id)))
    : null;

  // Auto-fill the end date from the plan's durationDays when plan/start changes.
  useEffect(() => {
    if (!form.planId || !form.startDate) return;
    const plan = plans.find((p) => p.id === form.planId);
    if (plan?.durationDays) {
      const start = new Date(form.startDate);
      if (!Number.isNaN(start.getTime())) {
        const end = new Date(start);
        end.setDate(end.getDate() + Number(plan.durationDays));
        setForm((f) => ({ ...f, endDate: toDateInput(end) }));
      }
    }
  }, [form.planId, form.startDate, plans]);

  const handleUpload = async (which: "id" | "passport", file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("File too large — keep it under 10 MB");
      return;
    }
    setUploads((u) => ({ ...u, [which]: true }));
    try {
      const { url } = await uploadFile(file, {
        folder: "members/kyc",
        category: file.type.startsWith("image/")
          ? "image"
          : file.type === "application/pdf"
            ? "pdf"
            : "file",
      });
      set(which === "id" ? "idDocumentUrl" : "passportDocumentUrl", url);
      toast.success("Document uploaded");
    } catch (err: any) {
      toast.error(err?.message || "Upload failed");
    } finally {
      setUploads((u) => ({ ...u, [which]: false }));
    }
  };

  const toggleInterest = (i: string) => {
    set(
      "interests",
      form.interests.includes(i)
        ? form.interests.filter((x) => x !== i)
        : [...form.interests, i],
    );
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim() || !form.email.trim()) {
      toast.error("First name, last name and email are required");
      return;
    }
    if (!form.phone.trim()) {
      toast.error("Phone number is required");
      return;
    }
    if (!form.gender) {
      toast.error("Select a gender");
      return;
    }
    if (memberType === "ACADEMY" && !form.dob) {
      toast.error("Date of birth is required for academy athletes");
      return;
    }
    // A real member must have a plan — otherwise they never show in the
    // membership-based Members directory. Require it before submit.
    if (!form.planId) {
      toast.error("Select a plan — every member needs one");
      return;
    }

    const primaryPlanPrice = Number(plans.find((p) => p.id === form.planId)?.price) || 0;
    const extrasPrice = extraPlanIds.reduce(
      (sum, id) => sum + (Number(plans.find((p) => p.id === id)?.price) || 0),
      0,
    );
    // Combined across every selected plan: all the checks below (deposit bound,
    // free-plan detection, gateway gating) care about the invoice total.
    const planPrice = primaryPlanPrice + extrasPrice;

    const rangeErr = assignDateError(
      form.startDate,
      form.endDate,
      [form.planId, ...extraPlanIds].map((id) => plans.find((p) => p.id === id)),
    );
    if (rangeErr) {
      toast.error(rangeErr);
      return;
    }
    // Validate the deposit before any network call: must be > 0 and < the plan total.
    const depositNum = Number(form.depositAmount);
    if (planPrice > 0 && form.billingMode === "deposit") {
      if (!Number.isFinite(depositNum) || depositNum <= 0 || depositNum >= planPrice) {
        toast.error(`Deposit must be greater than 0 and less than ${formatSAR(planPrice)}`);
        return;
      }
    }
    // Pay-link modes need their gateway configured (keys in Settings).
    const payLinkGateway = payLinkGatewayFor(form.billingMode);
    if (planPrice > 0 && payLinkGateway) {
      if (!providers.find((p) => p.provider === payLinkGateway)?.enabled) {
        toast.error(`${GATEWAY_LABEL[payLinkGateway]} is not configured. Add the keys in Settings.`);
        return;
      }
    }
    // Manual BNPL reference requires the reference text.
    if (planPrice > 0 && form.billingMode === "manual" && !form.paymentReference.trim()) {
      toast.error("Enter the BNPL payment reference.");
      return;
    }

    setSaving(true);
    const isPayLinkMode = !!payLinkGateway;
    // Billing payload differs by mode:
    //  - paid (free or "now")   → payNow:true records payment + activates
    //  - deposit                → depositAmount records a partial payment, membership stays PENDING
    //  - later / tabby / tamara → paymentMethod only; backend returns a payLink
    //                             ("later" is the card option, backed by Telr)
    //  - manual                 → manual-reference + bnplProvider + paymentReference
    // Discount % off the membership plan price (0–100). The backend applies
    // round(planPrice * pct / 100) as the invoice discount; sent on every mode.
    const discountPercent = Math.min(100, Math.max(0, Number(form.discountPercent) || 0));
    const billingFields: Record<string, unknown> =
      planPrice <= 0
        ? { payNow: true, paymentMethod: form.paymentMethod, discountPercent }
        : form.billingMode === "deposit"
          ? {
              payNow: false,
              depositAmount: depositNum,
              paymentMethod: form.paymentMethod,
              paymentReference: form.paymentReference.trim() || undefined,
              discountPercent,
            }
          : payLinkGateway
            ? { paymentMethod: payLinkGateway, discountPercent }
            : form.billingMode === "manual"
              ? {
                  paymentMethod: "manual-reference",
                  bnplProvider: form.bnplProvider,
                  paymentReference: form.paymentReference.trim(),
                  discountPercent,
                }
              : {
                  payNow: form.billingMode === "now",
                  paymentMethod: form.paymentMethod,
                  paymentReference: form.paymentReference.trim() || undefined,
                  discountPercent,
                };
    const billingToast = (status: string | undefined, label: string) =>
      planPrice <= 0
        ? `${label} — activated (free plan)`
        : form.billingMode === "manual"
          ? `${label} — BNPL reference recorded`
          : form.billingMode === "deposit"
            ? `${label} — deposit recorded, balance owed, membership pending`
            : status === "ACTIVE"
              ? `${label} — payment recorded, membership active`
              : `${label} — invoice raised, membership pending until paid`;
    try {
      if (memberType === "ACADEMY") {
        // Athlete = full academy record (creates linked User + CRM contact server-side)
        const athlete = await api.athletes.create({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim() || undefined,
          dob: new Date(form.dob).toISOString(),
          position: form.position,
          jerseyNumber: Number(form.jerseyNumber) || 0,
          gender: form.gender,
          nationality: form.nationality.trim() || undefined,
          idType: form.idNumber.trim() ? form.idType : undefined,
          idNumber: form.idNumber.trim() || undefined,
          idExpiry: form.idExpiry || null,
          idDocumentUrl: form.idDocumentUrl || undefined,
          passportNumber: form.passportNumber.trim() || undefined,
          passportDocumentUrl: form.passportDocumentUrl || undefined,
        });
        // Bill for the plan: PENDING membership + invoice; payNow records payment & activates.
        const res = await api.memberships.assign({
          athleteId: athlete.id,
          planId: form.planId,
          planIds: [form.planId, ...extraPlanIds],
          salesUserId: salesUserId || undefined,
          startDate: form.startDate || undefined,
          endDate: form.endDate || undefined,
          ...billingFields,
        });
        if (isPayLinkMode && res?.payLink?.url) {
          setPayLink({ url: res.payLink.url, provider: res.payLink.provider || payLinkGateway || "" });
          toast.success(`${payLinkGateway ? GATEWAY_LABEL[payLinkGateway] : "Pay"}-link created and emailed`);
        } else {
          toast.success(billingToast(res?.membership?.status, "Academy member created"));
          onCreated({ type: "ACADEMY", email: form.email.trim() });
        }
      } else {
        // Leisure = CRM contact with type=MEMBER + leisure tags + wellness profile
        const contact = await api.crm.create({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim() || undefined,
          email: form.email.trim(),
          phone: form.phone.trim() || undefined,
          type: "MEMBER",
          source: "admin",
          // The form requires a gender; it used to be dropped here, leaving every
          // new leisure member "UNSPECIFIED".
          gender: form.gender || undefined,
          tags: ["leisure", ...form.interests],
          notes: form.notes.trim() || undefined,
          dob: form.dob ? new Date(form.dob).toISOString() : undefined,
          clientGoal: form.clientGoal || undefined,
          preferredLanguage: form.preferredLanguage || undefined,
          idType: form.idNumber.trim() ? form.idType : undefined,
          nationalId: form.idNumber.trim() || undefined,
          idExpiry: form.idExpiry || null,
        });
        // Bill for the plan: PENDING membership + invoice; payNow records payment & activates.
        const res = await api.memberships.assign({
          crmContactId: contact.id,
          planId: form.planId,
          planIds: [form.planId, ...extraPlanIds],
          salesUserId: salesUserId || undefined,
          startDate: form.startDate || undefined,
          endDate: form.endDate || undefined,
          ...billingFields,
        });
        if (isPayLinkMode && res?.payLink?.url) {
          setPayLink({ url: res.payLink.url, provider: res.payLink.provider || payLinkGateway || "" });
          toast.success(`${payLinkGateway ? GATEWAY_LABEL[payLinkGateway] : "Pay"}-link created and emailed`);
        } else {
          toast.success(billingToast(res?.membership?.status, "Leisure member created"));
          onCreated({ type: "LEISURE", email: form.email.trim() });
        }
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to create member");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] gap-0 overflow-hidden p-0 sm:max-w-lg">
        <form onSubmit={submit} className="flex max-h-[90vh] flex-col">
          <DialogHeader className="border-b p-6">
            <DialogTitle>New member profile</DialogTitle>
            <DialogDescription>
              Pick a type — academy creates a full athlete record, leisure creates a customer record only.
            </DialogDescription>
          </DialogHeader>

          {/* Type tabs */}
          <div className="grid grid-cols-2 border-b">
            {(
              [
                { v: "ACADEMY", label: "Academy", desc: "Football athlete" },
                { v: "LEISURE", label: "Gym / Leisure", desc: "Gym / Padel / Swim / Rooftop" },
              ] as const
            ).map((t) => (
              <button
                key={t.v}
                type="button"
                onClick={() => setMemberType(t.v)}
                className={`px-4 py-3 text-left transition-colors ${
                  memberType === t.v
                    ? "bg-primary/10 border-b-2 border-primary"
                    : "border-b-2 border-transparent text-muted-foreground hover:bg-muted/40"
                }`}
              >
                <p className={`text-xs font-semibold uppercase tracking-wide ${memberType === t.v ? "text-primary" : ""}`}>
                  {t.label}
                </p>
                <p className="mt-0.5 text-[10px] opacity-70">{t.desc}</p>
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-6">
            <div className="grid grid-cols-2 gap-3">
              <Field label="First name *" htmlFor="nm-first">
                <Input
                  id="nm-first"
                  required
                  value={form.firstName}
                  onChange={(e) => set("firstName", e.target.value)}
                />
              </Field>
              <Field label="Last name *" htmlFor="nm-last">
                <Input
                  id="nm-last"
                  required
                  value={form.lastName}
                  onChange={(e) => set("lastName", e.target.value)}
                />
              </Field>
            </div>

            <Field label="Email *" htmlFor="nm-email">
              <Input
                id="nm-email"
                required
                type="email"
                value={form.email}
                onChange={(e) => set("email", e.target.value)}
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Phone *" htmlFor="nm-phone">
                <Input
                  id="nm-phone"
                  type="tel"
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  placeholder="+966 5X XXX XXXX"
                />
              </Field>
              <Field label="Gender *">
                <SelectField
                  value={form.gender}
                  onChange={(v) => set("gender", v)}
                  options={GENDER_OPTIONS}
                  placeholder="Select gender…"
                />
              </Field>
            </div>

            {memberType === "ACADEMY" ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Date of birth *" htmlFor="nm-dob">
                    <Input
                      id="nm-dob"
                      required
                      type="date"
                      value={form.dob}
                      onChange={(e) => set("dob", e.target.value)}
                    />
                  </Field>
                  <Field label="Nationality">
                    <ComboField
                      value={form.nationality}
                      onChange={(v) => set("nationality", v)}
                      options={NATIONALITY_OPTIONS}
                      placeholder="Select nationality…"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Position">
                    <SelectField
                      value={form.position}
                      onChange={(v) => set("position", v)}
                      options={POSITION_OPTIONS}
                    />
                  </Field>
                  <Field label="Jersey #" htmlFor="nm-jersey">
                    <Input
                      id="nm-jersey"
                      type="number"
                      min={0}
                      value={form.jerseyNumber}
                      onChange={(e) => set("jerseyNumber", e.target.value)}
                    />
                  </Field>
                </div>

                {/* KYC */}
                <div className="space-y-3 border-t pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Identification (optional but recommended)
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="ID type">
                      <SelectField
                        value={form.idType}
                        onChange={(v) => set("idType", v)}
                        options={ID_TYPE_OPTIONS}
                      />
                    </Field>
                    <Field label="ID number" htmlFor="nm-idnum">
                      <Input
                        id="nm-idnum"
                        className="font-mono"
                        value={form.idNumber}
                        onChange={(e) => set("idNumber", e.target.value)}
                        placeholder="e.g. 1234567890"
                      />
                    </Field>
                  </div>
                  <Field label="ID expiry date (optional)" htmlFor="nm-idexpiry">
                    <Input
                      id="nm-idexpiry"
                      type="date"
                      value={form.idExpiry}
                      onChange={(e) => set("idExpiry", e.target.value)}
                    />
                  </Field>
                  <Field label="ID document (image or PDF)">
                    <KycUploadInput
                      busy={uploads.id}
                      url={form.idDocumentUrl}
                      onSelect={(file) => handleUpload("id", file)}
                      onClear={() => set("idDocumentUrl", "")}
                    />
                  </Field>

                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Passport number" htmlFor="nm-passnum">
                      <Input
                        id="nm-passnum"
                        className="font-mono"
                        value={form.passportNumber}
                        onChange={(e) => set("passportNumber", e.target.value)}
                        placeholder="A12345678"
                      />
                    </Field>
                    <Field label="Passport document">
                      <KycUploadInput
                        busy={uploads.passport}
                        url={form.passportDocumentUrl}
                        onSelect={(file) => handleUpload("passport", file)}
                        onClear={() => set("passportDocumentUrl", "")}
                      />
                    </Field>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Date of birth" htmlFor="nm-dob-l">
                    <Input
                      id="nm-dob-l"
                      type="date"
                      value={form.dob}
                      onChange={(e) => set("dob", e.target.value)}
                    />
                  </Field>
                  <Field label="Nationality">
                    <ComboField
                      value={form.nationality}
                      onChange={(v) => set("nationality", v)}
                      options={NATIONALITY_OPTIONS}
                      placeholder="Select nationality…"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="ID type">
                    <SelectField
                      value={form.idType}
                      onChange={(v) => set("idType", v)}
                      options={ID_TYPE_OPTIONS}
                    />
                  </Field>
                  <Field label="ID number" htmlFor="nm-idnum-l">
                    <Input
                      id="nm-idnum-l"
                      className="font-mono"
                      value={form.idNumber}
                      onChange={(e) => set("idNumber", e.target.value)}
                      placeholder="e.g. 1234567890"
                    />
                  </Field>
                </div>

                <Field label="ID expiry date (optional)" htmlFor="nm-idexpiry-l">
                  <Input
                    id="nm-idexpiry-l"
                    type="date"
                    value={form.idExpiry}
                    onChange={(e) => set("idExpiry", e.target.value)}
                  />
                </Field>

                <Field label="Client goal">
                  <SelectField
                    value={form.clientGoal}
                    onChange={(v) => set("clientGoal", v)}
                    options={CLIENT_GOAL_OPTIONS}
                    placeholder="Select goal…"
                  />
                </Field>

                <Field label="Preferred language">
                  <SelectField
                    value={form.preferredLanguage}
                    onChange={(v) => set("preferredLanguage", v)}
                    options={LANGUAGE_OPTIONS}
                    placeholder="Select language…"
                  />
                </Field>

                <Field label="Interests">
                  <div className="flex flex-wrap gap-2">
                    {LEISURE_INTERESTS.map((i) => {
                      const active = form.interests.includes(i);
                      return (
                        <Button
                          key={i}
                          type="button"
                          size="sm"
                          variant={active ? "default" : "outline"}
                          onClick={() => toggleInterest(i)}
                        >
                          {i}
                        </Button>
                      );
                    })}
                  </div>
                </Field>

                <Field label="Notes" htmlFor="nm-notes">
                  <Textarea
                    id="nm-notes"
                    rows={3}
                    value={form.notes}
                    onChange={(e) => set("notes", e.target.value)}
                    placeholder="Anything staff should know"
                  />
                </Field>
              </>
            )}

            {/* Membership — shown for BOTH sides so every new member gets a real
                plan and appears in the membership-based directory. */}
            <div className="space-y-3 border-t pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Membership plan
              </p>
              <Field label="Plan *">
                <SelectField
                  value={form.planId}
                  onChange={(v) => set("planId", v)}
                  options={planOptions}
                  placeholder={plansLoading ? "Loading plans…" : "Select plan…"}
                />
              </Field>
              <Field label="Additional plans (optional)">
                <SelectField
                  value=""
                  onChange={(v) => {
                    if (v && v !== form.planId && !extraPlanIds.includes(v)) {
                      setExtraPlanIds((prev) => [...prev, v]);
                    }
                  }}
                  options={planOptions.filter((o) => o.value !== form.planId && !extraPlanIds.includes(o.value))}
                  placeholder="Add another plan…"
                />
                {extraPlanIds.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {extraPlanIds.map((id) => {
                      const pl = plans.find((p) => p.id === id);
                      return (
                        <span key={id} className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-1 text-xs">
                          {pl?.name || id}
                          <button
                            type="button"
                            aria-label="Remove plan"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => setExtraPlanIds((prev) => prev.filter((x) => x !== id))}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
                {extraPlanIds.length > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    One invoice, one membership per plan. All plans activate together when it&rsquo;s paid.
                  </p>
                )}
              </Field>
              {staff.length > 0 && (
                <Field label="Sales person (optional)">
                  <SelectField
                    value={salesUserId}
                    onChange={setSalesUserId}
                    options={[
                      { value: "", label: "— none —" },
                      ...staff.map((u: any) => ({ value: u.id, label: u.name || u.email || "(unnamed)" })),
                    ]}
                    placeholder="Select sales person…"
                  />
                </Field>
              )}
              <div className="grid grid-cols-2 gap-3">
                <Field label="Start date" htmlFor="nm-start">
                  <Input
                    id="nm-start"
                    type="date"
                    value={form.startDate}
                    onChange={(e) => set("startDate", e.target.value)}
                  />
                </Field>
                <Field label="End date" htmlFor="nm-end">
                  <Input
                    id="nm-end"
                    type="date"
                    min={form.startDate || undefined}
                    aria-invalid={!!newMemberDateError}
                    value={form.endDate}
                    onChange={(e) => set("endDate", e.target.value)}
                  />
                  {newMemberDateError && (
                    <p className="mt-1 text-xs text-destructive">{newMemberDateError}</p>
                  )}
                </Field>
              </div>

              {/* Billing — every membership is billed; no free passes. */}
              {form.planId
                ? (() => {
                    const sp = plans.find((p) => p.id === form.planId);
                    const price = Number(sp?.price) || 0;
                    if (price <= 0) {
                      return (
                        <div className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
                          Free plan — no payment required. The membership activates immediately.
                        </div>
                      );
                    }
                    const tabbyEnabled = providers.find((p) => p.provider === "tabby")?.enabled ?? false;
                    const tamaraEnabled = providers.find((p) => p.provider === "tamara")?.enabled ?? false;
                    const bnplDisabled: Record<string, boolean> = { tabby: !tabbyEnabled, tamara: !tamaraEnabled };
                    return (
                      <div className="space-y-3 rounded-md border p-3">
                        <span className="text-sm font-medium">Billing — {formatSAR(price)}</span>
                        <div className="grid grid-cols-3 gap-2">
                          {(
                            [
                              { v: "now", label: "Pay in full now" },
                              { v: "deposit", label: "Take a deposit" },
                              { v: "later", label: "Invoice + card pay-link" },
                              { v: "invoice", label: "Invoice only (pay later)" },
                              { v: "tabby", label: "Tabby (pay-link)" },
                              { v: "tamara", label: "Tamara (pay-link)" },
                              { v: "manual", label: "Manual BNPL reference" },
                            ] as const
                          ).map((m) => {
                            const disabled = bnplDisabled[m.v] === true;
                            return (
                              <button
                                key={m.v}
                                type="button"
                                disabled={disabled}
                                title={disabled ? "Add keys in Settings" : undefined}
                                onClick={() => set("billingMode", m.v)}
                                className={`rounded-md border px-3 py-2 text-sm ${form.billingMode === m.v ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted/50"} disabled:cursor-not-allowed disabled:opacity-50`}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                        {(form.billingMode === "tabby" || form.billingMode === "tamara") &&
                          bnplDisabled[form.billingMode] && (
                            <p className="text-xs text-muted-foreground">Add keys in Settings.</p>
                          )}
                        {/* Discount % — off the membership plan price (not the registration/kit fee). */}
                        <Field label="Discount % (optional)" htmlFor="nm-discount">
                          <Input
                            id="nm-discount"
                            type="number"
                            min={0}
                            max={100}
                            step={0.1}
                            value={form.discountPercent}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === "") return set("discountPercent", "");
                              const clamped = Math.min(100, Math.max(0, Number(raw) || 0));
                              set("discountPercent", String(clamped));
                            }}
                            placeholder="0"
                          />
                          {(() => {
                            const pct = Math.min(100, Math.max(0, Number(form.discountPercent) || 0));
                            if (pct <= 0) return null;
                            const discountAmount = Math.round(price * pct) / 100;
                            const netPrice = price - discountAmount;
                            const regFee = Number(sp?.registrationFee) || 0;
                            return (
                              <div className="mt-2 space-y-0.5 rounded-md border bg-muted/30 p-2 text-xs text-muted-foreground">
                                <div className="flex justify-between">
                                  <span>Membership price</span>
                                  <span>{formatSAR(price)}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>Discount ({pct}%)</span>
                                  <span>− {formatSAR(discountAmount)}</span>
                                </div>
                                <div className="flex justify-between font-medium text-foreground">
                                  <span>Net membership price</span>
                                  <span>{formatSAR(netPrice)}</span>
                                </div>
                                {regFee > 0 && (
                                  <p className="pt-1">
                                    Registration/kit fee {formatSAR(regFee)} is not discounted.
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                        </Field>
                        {form.billingMode === "deposit" && (
                          <Field label="Deposit amount (SAR)" htmlFor="nm-deposit">
                            <Input
                              id="nm-deposit"
                              type="number"
                              min={0}
                              max={price}
                              step="0.01"
                              value={form.depositAmount}
                              onChange={(e) => set("depositAmount", e.target.value)}
                              placeholder={`0 – ${formatSAR(price)}`}
                            />
                            <div className="mt-2 flex gap-2">
                              {[0.25, 0.5, 0.75].map((pct) => (
                                <Button
                                  key={pct}
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    set("depositAmount", String(Math.round(price * pct * 100) / 100))
                                  }
                                >
                                  {pct * 100}%
                                </Button>
                              ))}
                            </div>
                            <p className="mt-2 text-xs text-muted-foreground">
                              The deposit is recorded as a partial payment. The balance stays owed and
                              the member remains <strong>pending</strong> until paid in full.
                            </p>
                          </Field>
                        )}
                        {form.billingMode === "now" || form.billingMode === "deposit" ? (
                          <>
                            <Field label="Payment method">
                              <SelectField
                                value={form.paymentMethod}
                                onChange={(v) => set("paymentMethod", v)}
                                options={[
                                  { value: "cash", label: "Cash" },
                                  { value: "card", label: "Card" },
                                  { value: "bank-transfer", label: "Bank transfer" },
                                  { value: "cheque", label: "Cheque" },
                                ]}
                              />
                            </Field>
                            <Field label="Reference / Transaction ID" htmlFor="nm-payment-ref">
                              <Input
                                id="nm-payment-ref"
                                value={form.paymentReference}
                                onChange={(e) => set("paymentReference", e.target.value)}
                                placeholder="Transaction ID, cheque no., bank ref…"
                              />
                            </Field>
                          </>
                        ) : payLinkGatewayFor(form.billingMode) ? (
                          payLink ? (
                            <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                              <p className="text-xs font-medium text-foreground">
                                {payLink.provider === "tamara" ? "Tamara" : payLink.provider === "telr" ? "Card" : "Tabby"} pay-link
                              </p>
                              <div className="flex items-center gap-2">
                                <Input readOnly value={payLink.url} className="text-xs" />
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    navigator.clipboard
                                      ?.writeText(payLink.url)
                                      .then(() => toast.success("Pay-link copied"))
                                      .catch(() => toast.error("Could not copy"));
                                  }}
                                >
                                  <Copy className="h-4 w-4" />
                                </Button>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                Pay-link emailed to {form.email.trim() || "the customer"}.
                              </p>
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              A {GATEWAY_LABEL[payLinkGatewayFor(form.billingMode) ?? "telr"]} pay-link will be
                              created and emailed to {form.email.trim() || "the customer"}. The membership
                              stays <strong>pending</strong> until they complete payment.
                            </p>
                          )
                        ) : form.billingMode === "manual" ? (
                          <>
                            <Field label="BNPL provider">
                              <SelectField
                                value={form.bnplProvider}
                                onChange={(v) => set("bnplProvider", v === "tamara" ? "tamara" : "tabby")}
                                options={[
                                  { value: "tabby", label: "Tabby" },
                                  { value: "tamara", label: "Tamara" },
                                ]}
                              />
                            </Field>
                            <Field label="Reference / Transaction ID" htmlFor="nm-bnpl-ref">
                              <Input
                                id="nm-bnpl-ref"
                                value={form.paymentReference}
                                onChange={(e) => set("paymentReference", e.target.value)}
                                placeholder="BNPL order / payment reference…"
                              />
                            </Field>
                            <p className="text-xs text-muted-foreground">
                              Records a payment already taken through{" "}
                              {form.bnplProvider === "tamara" ? "Tamara" : "Tabby"} outside the system, by reference.
                            </p>
                          </>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            An invoice will be issued. The member stays <strong>pending</strong> (no access) until it&rsquo;s paid.
                          </p>
                        )}
                      </div>
                    );
                  })()
                : null}
            </div>
          </div>

          <DialogFooter className="border-t p-4">
            {payLink ? (
              <Button
                type="button"
                onClick={() => onCreated({ type: memberType, email: form.email.trim() })}
              >
                Done
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving…" : "Create Member"}
                </Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── KYC file upload input ───────────────────────────────────────────────────────

function KycUploadInput({
  busy,
  url,
  onSelect,
  onClear,
}: {
  busy: boolean;
  url: string;
  onSelect: (file: File | undefined) => void;
  onClear: () => void;
}) {
  if (busy) {
    return (
      <div className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-xs text-muted-foreground">
        <span className="h-3 w-3 animate-spin rounded-full border border-primary border-t-transparent" />
        Uploading…
      </div>
    );
  }
  if (url) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs">
        <Check className="h-4 w-4 text-emerald-500" />
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 truncate text-emerald-600 hover:underline dark:text-emerald-400"
        >
          Uploaded — view file
        </a>
        <Button type="button" variant="ghost" size="icon-xs" onClick={onClear} title="Replace">
          <Close />
        </Button>
      </div>
    );
  }
  return (
    <Input
      type="file"
      accept="image/*,application/pdf"
      onChange={(e) => {
        onSelect(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );
}

// ─── Reusable select wrapper (label-from-options ItemText) ───────────────────────

function SelectField({
  value,
  onChange,
  options,
  placeholder = "Select…",
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(v) => onChange(String(v))}
    >
      <SelectTrigger className="w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ─── Searchable combobox wrapper (string value in / out) ─────────────────────────

type ComboOption = { value: string; label: string };

/**
 * Thin wrapper over the base-ui Combobox that keeps the bound value a plain
 * string (like SelectField) while giving a searchable, type-to-filter list.
 * The selected option object is derived from `value` each render so identity
 * matching against `items` stays stable.
 */
function ComboField({
  value,
  onChange,
  options,
  placeholder = "Select…",
}: {
  value: string;
  onChange: (v: string) => void;
  options: ComboOption[];
  placeholder?: string;
}) {
  const selected = options.find((o) => o.value === value) ?? null;
  return (
    <Combobox
      items={options}
      value={selected}
      onValueChange={(next: ComboOption | null) => onChange(next ? next.value : "")}
      itemToStringLabel={(o: ComboOption) => o.label}
    >
      <ComboboxInput placeholder={placeholder} className="w-full" showClear={!!selected} />
      <ComboboxContent>
        <ComboboxEmpty>No matches.</ComboboxEmpty>
        <ComboboxList>
          {(o: ComboOption) => (
            <ComboboxItem key={o.value} value={o}>
              {o.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

// ─── Edit Membership dialog ──────────────────────────────────────────────────────

function EditMembershipDialog({
  membership,
  onClose,
  onSaved,
}: {
  membership: Membership;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    planId: membership.planId || membership.plan?.id || "",
    // The list shows an ended-but-still-ACTIVE membership as EXPIRED (a display
    // override); edit from the real stored value so extending the end date to renew
    // doesn't silently save EXPIRED.
    status: membership.storedStatus || membership.status || "PENDING",
    startDate: toDateInput(membership.startDate),
    endDate: toDateInput(membership.endDate),
    autoRenew: !!membership.autoRenew,
    notes: membership.notes || "",
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    api.plans
      .list({ limit: 1000 })
      .then((res: any) => setPlans(Array.isArray(res) ? res : res?.data || []))
      .catch(() => setPlans([]))
      .finally(() => setLoading(false));
  }, []);

  const dateError = endDateError(form.startDate, form.endDate);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dateError) {
      toast.error(dateError);
      return;
    }
    setSaving(true);
    try {
      await api.memberships.update(membership.id, {
        planId: form.planId || undefined,
        status: form.status,
        startDate: form.startDate || undefined,
        endDate: form.endDate || null,
        autoRenew: !!form.autoRenew,
        notes: form.notes?.trim() || null,
      });
      toast.success("Membership updated");
      onSaved();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save membership");
    } finally {
      setSaving(false);
    }
  };

  const planOptions = plans.map((p) => ({
    value: p.id,
    label: `${p.name}${p.price != null ? ` — ${formatSAR(p.price)}` : ""}`,
  }));
  const headerName = displayName(membership) || "Membership";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] gap-0 overflow-hidden p-0 sm:max-w-lg">
        <form onSubmit={submit} className="flex max-h-[90vh] flex-col">
          <DialogHeader className="border-b p-6">
            <DialogTitle>{headerName}</DialogTitle>
            <DialogDescription>Adjust plan, dates, status or notes.</DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="p-10 text-center text-muted-foreground">Loading plans…</div>
          ) : (
            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              <Field label="Plan">
                <SelectField
                  value={form.planId}
                  onChange={(v) => set("planId", v)}
                  options={planOptions}
                  placeholder="Select plan…"
                />
              </Field>

              <Field label="Status">
                <SelectField
                  value={form.status}
                  onChange={(v) => set("status", v)}
                  options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
                />
              </Field>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Start date" htmlFor="em-start">
                  <Input
                    id="em-start"
                    type="date"
                    value={form.startDate}
                    onChange={(e) => set("startDate", e.target.value)}
                  />
                </Field>
                <Field label="End date" htmlFor="em-end">
                  <Input
                    id="em-end"
                    type="date"
                    min={form.startDate || undefined}
                    aria-invalid={!!dateError}
                    value={form.endDate}
                    onChange={(e) => set("endDate", e.target.value)}
                  />
                  {dateError && <p className="mt-1 text-xs text-destructive">{dateError}</p>}
                </Field>
              </div>

              <div className="flex items-center gap-3">
                <Switch
                  id="em-autorenew"
                  checked={form.autoRenew}
                  onCheckedChange={(v) => set("autoRenew", !!v)}
                />
                <Label htmlFor="em-autorenew">Auto-renew at end date</Label>
              </div>

              <Field label="Notes" htmlFor="em-notes">
                <Textarea
                  id="em-notes"
                  rows={3}
                  value={form.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  placeholder="Internal notes (optional)"
                />
              </Field>
            </div>
          )}

          <DialogFooter className="border-t p-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || loading || !!dateError}>
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── ESA arena: player account, wristband, credits, index ──────────────────────

const ESA_ATTRIBUTES = ["passing", "vision", "finishing", "dribbling", "control", "acceleration", "stamina", "concentration"];

function EsaDialog({
  kind,
  id,
  name,
  onClose,
}: {
  kind: "contact" | "athlete";
  id: string;
  name: string;
  onClose: () => void;
}) {
  const { can } = usePermissions();
  const canManage = can("memberships:allocate");
  const [ver, setVer] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uid, setUid] = useState("");
  const [creditsEdit, setCreditsEdit] = useState<string | null>(null);

  const { data, loading, error: loadError } = useAsync<any>(() => api.esa.player(kind, id), `esa:${kind}:${id}:${ver}`, { keepPrevious: true });
  const hasPlayer = !!data?.player;
  const { data: index } = useAsync<any>(
    () => (hasPlayer ? api.esa.index(kind, id).catch(() => null) : Promise.resolve(null)),
    `esa-idx:${kind}:${id}:${ver}:${hasPlayer}`,
    { keepPrevious: true },
  );
  const initialLoad = loading && !data;
  const credits = creditsEdit ?? (data?.player?.credit != null ? String(data.player.credit) : "");
  const setCredits = (v: string) => setCreditsEdit(v);

  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      setCreditsEdit(null);
      setVer((v) => v + 1);
    } catch (err: any) {
      toast.error(err?.message || "ESA request failed");
    } finally {
      setBusy(false);
    }
  };

  const player = data?.player;
  const ent = data?.entitlement;
  const ready = data?.enabled && data?.configured;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>ESA arena</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>

        {initialLoad ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1 text-sm">
            {loadError && <p className="text-xs text-destructive">{loadError}</p>}
            {!ready && (
              <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                The ESA gateway isn&apos;t enabled/configured yet — set it up in Settings → Integrations.
              </p>
            )}

            <div className="space-y-1 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Access</span>
                <Badge variant={ent?.entitled ? "secondary" : "outline"}>
                  {ent?.entitled ? "Entitled" : "Not entitled"}
                </Badge>
              </div>
              {(ent?.plans ?? []).map((m: any) => (
                <div key={m.id} className="flex justify-between gap-3 text-xs text-muted-foreground">
                  <span>{m.plan}</span>
                  <span>
                    {m.status}
                    {m.endDate ? ` · ends ${formatDate(m.endDate)}` : ""}
                  </span>
                </div>
              ))}
              {!ent?.entitled && (
                <p className="pt-1 text-xs text-muted-foreground">
                  Needs an ACTIVE membership on an ESA-enabled plan. Frozen, pending, cancelled or expired memberships don&apos;t grant access.
                </p>
              )}
            </div>

            {player ? (
              <>
                <div className="space-y-1 rounded-lg border border-border p-3">
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Player</span>
                    <span className="font-mono">{player.username}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Account</span>
                    <Badge variant={player.active ? "secondary" : "outline"}>{player.active ? "Active" : "Deactivated"}</Badge>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Last synced</span>
                    <span>{player.lastSyncedAt ? formatDate(player.lastSyncedAt) : "—"}</span>
                  </div>
                  {player.lastError && (
                    <p className="pt-1 text-xs text-destructive">Last sync error: {player.lastError}</p>
                  )}
                </div>

                <div className="space-y-2 rounded-lg border border-border p-3">
                  <Label htmlFor="esa-credits">Play credits</Label>
                  <div className="flex gap-2">
                    <Input
                      id="esa-credits"
                      type="number"
                      min="0"
                      value={credits}
                      onChange={(e) => setCredits(e.target.value)}
                      disabled={!canManage || busy}
                    />
                    {canManage && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || credits === ""}
                        onClick={() => run(() => api.esa.setCredits(kind, id, Number(credits)), "Credits updated")}
                      >
                        Set
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border border-border p-3">
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="esa-uid">NFC wristband</Label>
                    {player.nfcId && (
                      <span className="text-xs text-muted-foreground">expires {player.nfcExpiry?.slice(0, 10)}</span>
                    )}
                  </div>
                  {player.nfcId && <p className="font-mono text-xs">{player.nfcId}</p>}
                  {canManage && (
                    <div className="flex gap-2">
                      <Input
                        id="esa-uid"
                        value={uid}
                        onChange={(e) => setUid(e.target.value)}
                        placeholder="Scan or paste UID, e.g. 04:0C:1C:BA:F8:11:91"
                        disabled={busy || !ent?.entitled}
                      />
                      <Button
                        type="button"
                        disabled={busy || !uid.trim() || !ent?.entitled}
                        onClick={() =>
                          run(async () => {
                            await api.esa.assignWristband(kind, id, uid);
                            setUid("");
                          }, player.nfcId ? "Wristband replaced" : "Wristband assigned")
                        }
                      >
                        {player.nfcId ? "Replace" : "Assign"}
                      </Button>
                      {player.nfcId && (
                        <Button
                          type="button"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => run(() => api.esa.removeWristband(kind, id), "Wristband removed")}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    The UID is converted to the gateway&apos;s ISO HEX format automatically. The wristband expiry follows the membership end date.
                  </p>
                </div>

                {index?.has_data && (
                  <div className="space-y-2 rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium">ESA Index</span>
                      <span>
                        <span className="text-lg font-semibold">{index.average}</span>
                        {index.level ? <span className="ml-2 text-xs text-muted-foreground">{index.level}</span> : null}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                      {ESA_ATTRIBUTES.map((a) => (
                        <div key={a} className="flex justify-between capitalize">
                          <span className="text-muted-foreground">{a}</span>
                          <span>{index.index?.[a] ?? "—"}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {index && index.has_data === false && (
                  <p className="text-xs text-muted-foreground">No ESA Index data available yet.</p>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                No ESA account yet. It is created automatically once the member holds an active membership on an ESA-enabled plan
                {canManage ? " — or use Sync now to create it immediately." : "."}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {canManage && ready && (
            <Button
              type="button"
              variant="outline"
              disabled={busy || initialLoad}
              onClick={() => run(() => api.esa.sync(kind, id), "Synced with ESA")}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Sync now
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Freeze usage: summary, history, unfreeze preview ───────────────────────────

/** What an unfreeze would do today: unused days of every open freeze are refunded. */
function unfreezePreview(m: Membership): { refund: number; newEnd: Date | null } {
  const today = startOfDay(new Date());
  let refund = 0;
  for (const f of (m.freezes ?? []).filter((x: any) => !x.endedAt)) {
    const used = Math.max(
      0,
      Math.min(Number(f.days) || 0, differenceInCalendarDays(today, startOfDay(new Date(f.startDate)))),
    );
    refund += (Number(f.days) || 0) - used;
  }
  const end = m.endDate ? new Date(m.endDate as string) : null;
  return { refund, newEnd: end && refund ? addDays(end, -refund) : null };
}

/** Compact "froze N days · ends X (was Y)" line — opens the full history. */
function FreezeSummary({ m, onOpen }: { m: Membership; onOpen: () => void }) {
  const freezes: any[] = m.freezes ?? [];
  const days = Number(m.freezeDays) || 0;
  if (!freezes.length && !days) return null;
  const original = m.originalEndDate ? formatDate(m.originalEndDate) : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center gap-1 text-left text-xs text-sky-600 hover:underline dark:text-sky-400"
      title="View freeze history"
    >
      <Clock className="h-3 w-3 shrink-0" />
      <span>
        {days} day{days === 1 ? "" : "s"} frozen
        {m.endDate ? ` · ends ${formatDate(m.endDate)}` : ""}
        {original && original !== formatDate(m.endDate) ? ` (was ${original})` : ""}
      </span>
    </button>
  );
}

/** One row of a membership's freeze log, as returned by the API. */
interface FreezeLogRow {
  id: string;
  startDate: string;
  endDate: string;
  days: number;
  usedDays?: number | null;
  refundedDays?: number | null;
  endedAt?: string | null;
  endDateBefore?: string | null;
  endDateAfter?: string | null;
  isLegacy?: boolean;
}

function FreezeHistoryDialog({
  membership,
  memberName,
  canEdit,
  onClose,
  onSaved,
}: {
  membership: Membership;
  memberName: string;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (updated: Membership) => void;
}) {
  const freezes: FreezeLogRow[] = membership.freezes ?? [];
  // One freeze at a time can be in "edit dates" mode.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [saving, setSaving] = useState(false);

  const startEdit = (f: FreezeLogRow) => {
    setEditingId(f.id);
    setFrom(toDateInput(f.startDate));
    setTo(toDateInput(f.endDate));
  };

  /** What saving would do, for the live preview: days in the window, and the end-date change. */
  const previewFor = (f: FreezeLogRow) => {
    if (!from || !to) return null;
    const days = differenceInCalendarDays(new Date(`${to}T00:00:00Z`), new Date(`${from}T00:00:00Z`)) + 1;
    if (days < 1) return { days, invalid: true as const };
    const kept = (Number(f.days) || 0) - (Number(f.refundedDays) || 0);
    const delta = days - kept;
    const end = membership.endDate ? addDays(new Date(membership.endDate as string), delta) : null;
    return { days, delta, end, invalid: false as const };
  };

  const saveEdit = async (f: FreezeLogRow) => {
    setSaving(true);
    try {
      const updated = await api.memberships.editFreeze(membership.id, f.id, { startDate: from, endDate: to });
      toast.success("Freeze dates updated");
      setEditingId(null);
      onSaved(updated);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the freeze");
    } finally {
      setSaving(false);
    }
  };
  const maxFreezeDays: number | null = membership.plan?.maxFreezeDays ?? null;
  const used = Number(membership.freezeDays) || 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Freeze history</DialogTitle>
          <DialogDescription>
            {memberName} · {membership.plan?.name || "Membership"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1 rounded-lg border border-border bg-muted/30 p-3 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Original end date</span>
            <span>{membership.originalEndDate ? formatDate(membership.originalEndDate) : "—"}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Current end date</span>
            <span className="font-semibold">{formatDate(membership.endDate)}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Freeze days used</span>
            <span>
              {used}
              {maxFreezeDays != null ? ` of ${maxFreezeDays} (${Math.max(0, maxFreezeDays - used)} left)` : " (no cap)"}
            </span>
          </div>
        </div>

        <div className="max-h-64 space-y-2 overflow-y-auto">
          {freezes.length === 0 && (
            <p className="text-sm text-muted-foreground">No freeze windows recorded.</p>
          )}
          {freezes.map((f) => {
            const open = !f.endedAt;
            const refunded = Number(f.refundedDays) || 0;
            return (
              <div key={f.id} className="rounded-lg border border-border p-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    {formatDate(f.startDate)} → {formatDate(f.endDate)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant={open ? "secondary" : "outline"}>{open ? "Frozen now" : "Ended"}</Badge>
                    {canEdit && editingId !== f.id && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() => startEdit(f)}
                        title="Edit freeze dates"
                        aria-label="Edit freeze dates"
                      >
                        <SquarePen />
                      </Button>
                    )}
                  </div>
                </div>
                {editingId === f.id &&
                  (() => {
                    const pv = previewFor(f);
                    return (
                      <div className="mt-2 space-y-2 rounded-md bg-muted/40 p-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-1 text-xs text-muted-foreground">
                            First frozen day
                            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                          </label>
                          <label className="space-y-1 text-xs text-muted-foreground">
                            Last frozen day
                            <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
                          </label>
                        </div>
                        <p className="text-xs">
                          {!pv ? (
                            <span className="text-muted-foreground">Pick both dates.</span>
                          ) : pv.invalid ? (
                            <span className="text-destructive">The last day can&apos;t be before the first.</span>
                          ) : (
                            <>
                              <span className="font-medium">
                                {pv.days} day{pv.days === 1 ? "" : "s"}
                              </span>
                              {pv.delta !== 0 && pv.end ? (
                                <span className="text-muted-foreground">
                                  {" "}
                                  · membership end date {formatDate(membership.endDate)} →{" "}
                                  <span className="font-semibold text-foreground">{formatDate(pv.end)}</span> (
                                  {pv.delta > 0 ? "+" : ""}
                                  {pv.delta} day{Math.abs(pv.delta) === 1 ? "" : "s"})
                                </span>
                              ) : (
                                <span className="text-muted-foreground"> · membership end date unchanged</span>
                              )}
                            </>
                          )}
                        </p>
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="outline" size="sm" onClick={() => setEditingId(null)} disabled={saving}>
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => saveEdit(f)}
                            disabled={saving || !pv || pv.invalid}
                          >
                            {saving ? "Saving…" : "Save dates"}
                          </Button>
                        </div>
                      </div>
                    );
                  })()}
                <p className="mt-1 text-xs text-muted-foreground">
                  {open
                    ? `${f.days} day${f.days === 1 ? "" : "s"} credited`
                    : `${f.usedDays ?? f.days} day${(f.usedDays ?? f.days) === 1 ? "" : "s"} frozen`}
                  {refunded > 0 ? ` · ${refunded} unused day${refunded === 1 ? "" : "s"} refunded` : ""}
                  {f.endDateBefore && f.endDateAfter
                    ? ` · end date ${formatDate(f.endDateBefore)} → ${formatDate(f.endDateAfter)}`
                    : ""}
                  {f.isLegacy ? " · recorded before freeze history existed (dates approximate)" : ""}
                </p>
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Freeze dialog (replaces window.prompt) ──────────────────────────────────────

type FreezeRange = { from?: Date; to?: Date };

/** Lightweight month calendar with inclusive range selection (no extra deps). */
function RangeCalendar({
  value,
  onChange,
  minDate,
}: {
  value: FreezeRange;
  onChange: (r: FreezeRange) => void;
  minDate?: Date;
}) {
  const [month, setMonth] = useState<Date>(startOfMonth(value.from ?? new Date()));
  const days = eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 0 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 0 }),
  });
  const min = minDate ? startOfDay(minDate) : null;
  const { from, to } = value;

  const pick = (d: Date) => {
    if (min && isBefore(d, min)) return;
    if (!from || (from && to)) onChange({ from: d, to: undefined });
    else if (isBefore(d, from)) onChange({ from: d, to: from });
    else onChange({ from, to: d });
  };

  const isEndpoint = (d: Date) => !!((from && isSameDay(d, from)) || (to && isSameDay(d, to)));
  const isMiddle = (d: Date) =>
    !!(from && to && differenceInCalendarDays(d, from) > 0 && differenceInCalendarDays(to, d) > 0);

  return (
    <div className="rounded-lg border border-border p-3">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, -1))}
          className="rounded px-2 py-1 text-muted-foreground hover:bg-muted"
          aria-label="Previous month"
        >
          ‹
        </button>
        <span className="text-sm font-medium">{format(month, "MMMM yyyy")}</span>
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, 1))}
          className="rounded px-2 py-1 text-muted-foreground hover:bg-muted"
          aria-label="Next month"
        >
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] font-medium uppercase text-muted-foreground">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
          <div key={d} className="py-1">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {days.map((d) => {
          const disabled = !!(min && isBefore(d, min));
          const outside = !isSameMonth(d, month);
          const end = isEndpoint(d);
          const mid = isMiddle(d);
          return (
            <button
              key={d.toISOString()}
              type="button"
              disabled={disabled}
              onClick={() => pick(d)}
              className={cn(
                "h-8 rounded text-xs transition-colors",
                end && "bg-[#FFCF01] font-semibold text-[#011b2b]",
                mid && "bg-[#FFCF01]/20",
                !end && !mid && !disabled && "hover:bg-muted",
                outside && !end && !mid && "text-muted-foreground/40",
                disabled && "pointer-events-none opacity-30",
              )}
            >
              {format(d, "d")}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FreezeDialog({
  membership,
  memberName,
  onClose,
  onFrozen,
}: {
  membership: Membership;
  memberName: string;
  onClose: () => void;
  onFrozen: () => void;
}) {
  const [range, setRange] = useState<FreezeRange>({});
  const [saving, setSaving] = useState(false);

  // Lifetime freeze cap (null = unlimited) + how many days are already used.
  const maxFreezeDays: number | null = membership.plan?.maxFreezeDays ?? null;
  const usedFreezeDays = Number(membership.freezeDays) || 0;
  const remainingDays =
    maxFreezeDays != null ? Math.max(0, maxFreezeDays - usedFreezeDays) : null;

  const freezeDays =
    range.from && range.to ? differenceInCalendarDays(range.to, range.from) + 1 : 0;
  const currentEnd = membership.endDate ? new Date(membership.endDate as string) : null;
  const newExpiry = currentEnd && freezeDays ? addDays(currentEnd, freezeDays) : null;
  const exceedsCap = remainingDays != null && freezeDays > remainingDays;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!range.from || !range.to || freezeDays <= 0) {
      toast.error("Select a freeze date range on the calendar.");
      return;
    }
    if (exceedsCap) {
      toast.error(`That's ${freezeDays} days — the plan allows ${remainingDays} more.`);
      return;
    }
    setSaving(true);
    try {
      await api.memberships.freeze(membership.id, {
        freezeStartDate: toDateInput(range.from),
        freezeDays,
      });
      toast.success(`Froze ${memberName}'s membership for ${freezeDays} day${freezeDays === 1 ? "" : "s"}`);
      onFrozen();
    } catch (err: any) {
      toast.error(err?.message || "Failed to freeze membership");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Freeze membership</DialogTitle>
            <DialogDescription>
              Pick the dates to freeze {memberName}&apos;s membership. The end date is extended by
              the number of frozen days.
            </DialogDescription>
          </DialogHeader>

          <RangeCalendar value={range} onChange={setRange} minDate={new Date()} />

          <div className="space-y-1 rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Freeze period</span>
              <span className="font-medium">
                {range.from && range.to
                  ? `${formatDate(range.from)} → ${formatDate(range.to)} (${freezeDays} day${freezeDays === 1 ? "" : "s"})`
                  : "Select a range"}
              </span>
            </div>
            {membership.originalEndDate && (
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Original expiry</span>
                <span>{formatDate(membership.originalEndDate)}</span>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Current expiry</span>
              <span>{currentEnd ? formatDate(currentEnd) : "—"}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">New expiry</span>
              <span className="font-semibold text-[#FFCF01]">
                {newExpiry ? formatDate(newExpiry) : currentEnd ? formatDate(currentEnd) : "—"}
              </span>
            </div>
          </div>

          {maxFreezeDays != null && (
            <p className={cn("text-xs", exceedsCap ? "text-destructive" : "text-muted-foreground")}>
              Max {maxFreezeDays} freeze day{maxFreezeDays === 1 ? "" : "s"} for this plan
              {usedFreezeDays > 0 ? ` · ${usedFreezeDays} used` : ""}
              {remainingDays != null ? ` · ${remainingDays} remaining` : ""}
              {exceedsCap ? " — selection exceeds the cap" : ""}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !range.from || !range.to || exceedsCap}>
              {saving ? "Freezing…" : "Freeze"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Family Members dialog ───────────────────────────────────────────────────────

const EMPTY_FAMILY = {
  firstName: "",
  lastName: "",
  dob: "",
  gender: "",
  relation: "CHILD",
  idType: "NATIONAL_ID",
  idNumber: "",
  school: "",
  notes: "",
};

function FamilyMembersDialog({
  contactId,
  membershipId,
  anchorMembershipId,
  memberName,
  onChanged,
  onClose,
}: {
  contactId: string;
  membershipId: string;
  anchorMembershipId: string;
  memberName: string;
  onChanged?: () => void;
  onClose: () => void;
}) {
  // Covered members — free, active memberships linked to the family-package
  // (anchor) membership. Loaded + managed entirely through the memberships API.
  const [covered, setCovered] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Linked members — EXISTING contacts attached to this family who keep their
  // own plan & billing. Managed through the crm family-links API, keyed on the
  // payer's contactId.
  const [linked, setLinked] = useState<any[]>([]);
  const [linkedLoading, setLinkedLoading] = useState(true);
  const [unlinkTarget, setUnlinkTarget] = useState<any | null>(null);
  const [unlinking, setUnlinking] = useState(false);

  // Add mode — "link" (attach an existing person, default) vs "new" (create a
  // brand-new covered member via the rich form).
  const [addMode, setAddMode] = useState<"link" | "new">("link");

  // Link-existing search state.
  const [linkSearch, setLinkSearch] = useState("");
  const [linkSearching, setLinkSearching] = useState(false);
  const [linkResults, setLinkResults] = useState<any[]>([]);
  const [linkRelation, setLinkRelation] = useState("");
  const [linkingId, setLinkingId] = useState<string | null>(null);

  // Service plans (non-family). A plan with requiresAthlete is an academy plan.
  const [plans, setPlans] = useState<any[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);

  // Add-a-member form.
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    relation: "",
    planId: "",
    gender: "",
    dob: "",
    phone: "",
    email: "",
    nationality: "",
    idType: "NATIONAL_ID",
    idNumber: "",
    idExpiry: "",
  });
  const [adding, setAdding] = useState(false);
  const setField = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  // Reference void so unused props don't trip lint — membershipId is kept on the
  // contract for callers/back-compat even though covered members anchor on
  // anchorMembershipId. contactId IS used now for linked family-link management.
  void membershipId;

  const loadCovered = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.memberships.list({
        familyMembershipId: anchorMembershipId,
        limit: 50,
      });
      setCovered(Array.isArray(res) ? res : res?.data || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load covered members");
    } finally {
      setLoading(false);
    }
  }, [anchorMembershipId]);

  // Linked members live on the payer's contact as family links — keep their own
  // plan & billing (or have no plan yet). Normalize array | { data }.
  const loadLinked = useCallback(async () => {
    setLinkedLoading(true);
    try {
      const res = await api.crm.listFamily(contactId);
      setLinked(Array.isArray(res) ? res : res?.data || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load linked members");
    } finally {
      setLinkedLoading(false);
    }
  }, [contactId]);

  useEffect(() => {
    loadCovered();
  }, [loadCovered]);

  useEffect(() => {
    loadLinked();
  }, [loadLinked]);

  // Best display name for a linked family-link row — prefer the embedded
  // contact, fall back to denormalized firstName/lastName on the link itself.
  const linkedLabel = useCallback((link: any) => {
    const c = link?.memberContact;
    if (c) return `${c.firstName || ""} ${c.lastName || ""}`.trim() || "this member";
    return `${link?.firstName || ""} ${link?.lastName || ""}`.trim() || "this member";
  }, []);

  // Ids already attached to this family (payer + covered + linked) so the search
  // can hide people who are already in.
  const excludedIds = useMemo(() => {
    const ids = new Set<string>([contactId]);
    for (const m of covered) {
      if (m?.crmContact?.id) ids.add(m.crmContact.id);
    }
    for (const link of linked) {
      const mid = link?.memberContactId || link?.memberContact?.id;
      if (mid) ids.add(mid);
    }
    return ids;
  }, [contactId, covered, linked]);

  // Debounced contact search (~300ms) for the "Link existing" flow — mirrors the
  // Assign dialog's pattern. Excludes people already in the family.
  useEffect(() => {
    if (addMode !== "link") return;
    const term = linkSearch.trim();
    if (!term) {
      setLinkResults([]);
      setLinkSearching(false);
      return;
    }
    setLinkSearching(true);
    const handle = setTimeout(async () => {
      try {
        const res = await api.crm.list({ q: term, limit: 8 });
        const list = Array.isArray(res) ? res : (res as any)?.data || [];
        setLinkResults(list.filter((r: any) => !excludedIds.has(r.id)));
      } catch (err: any) {
        toast.error(err?.message || "Search failed");
        setLinkResults([]);
      } finally {
        setLinkSearching(false);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [linkSearch, addMode, excludedIds]);

  // Load the service plans once. A family-package plan can't be a covered
  // service, so those are excluded from the picker.
  useEffect(() => {
    api.plans
      .list({ limit: 1000, isActive: true })
      .then((res: any) => setPlans(Array.isArray(res) ? res : res?.data || []))
      .catch(() => setPlans([]))
      .finally(() => setPlansLoading(false));
  }, []);

  const servicePlans = useMemo(
    () =>
      plans.filter(
        (p) => !(p as { isFamilyPlan?: boolean }).isFamilyPlan,
      ),
    [plans],
  );

  const planOptions = useMemo(
    () =>
      servicePlans.map((p) => ({
        value: p.id,
        label: `${p.name}${p.requiresAthlete ? " · Academy" : ""}${
          p.price != null ? ` — ${formatSAR(p.price)}` : ""
        }`,
      })),
    [servicePlans],
  );

  const selectedPlan = useMemo(
    () => servicePlans.find((p) => p.id === form.planId) || null,
    [servicePlans, form.planId],
  );
  const requiresAthlete = !!selectedPlan?.requiresAthlete;

  // Best display name for a covered membership row.
  const coveredLabel = (m: any) => {
    const a = m?.athlete;
    if (a) return `${a.firstName || ""} ${a.lastName || ""}`.trim() || "this member";
    const c = m?.crmContact;
    if (c) return `${c.firstName || ""} ${c.lastName || ""}`.trim() || "this member";
    return "this member";
  };

  const resetForm = () =>
    setForm({
      firstName: "", lastName: "", relation: "", planId: "", gender: "",
      dob: "", phone: "", email: "", nationality: "", idType: "NATIONAL_ID", idNumber: "", idExpiry: "",
    });

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim()) {
      toast.error("First and last name are required");
      return;
    }
    if (!form.gender) {
      toast.error("Please select a gender");
      return;
    }
    if (!form.planId) {
      toast.error("Pick a service for this member");
      return;
    }
    if (requiresAthlete && (!form.dob || !form.email.trim())) {
      toast.error("Date of birth and email are required for academy members");
      return;
    }
    const relationLabel =
      RELATION_OPTIONS.find((r) => r.value === form.relation)?.label || undefined;
    setAdding(true);
    try {
      if (requiresAthlete) {
        const a = await api.athletes.create({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          dob: new Date(form.dob).toISOString(),
          gender: form.gender,
          email: form.email.trim(),
          phone: form.phone.trim() || undefined,
          nationality: form.nationality || undefined,
          idNumber: form.idNumber.trim() || undefined,
          idType: form.idNumber.trim() ? form.idType : undefined,
          idExpiry: form.idExpiry || null,
        });
        await api.memberships.assign({
          familyMembershipId: anchorMembershipId,
          athleteId: a.id,
          planId: form.planId,
          notes: relationLabel,
        });
      } else {
        const c = await api.crm.create({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          gender: form.gender,
          dob: form.dob ? new Date(form.dob).toISOString() : undefined,
          phone: form.phone.trim() || undefined,
          email: form.email.trim() || undefined,
          nationalId: form.idNumber.trim() || undefined,
          idType: form.idNumber.trim() ? form.idType : undefined,
          idExpiry: form.idExpiry || null,
          type: "CUSTOMER",
        });
        await api.memberships.assign({
          familyMembershipId: anchorMembershipId,
          crmContactId: c.id,
          planId: form.planId,
          notes: relationLabel,
        });
      }
      toast.success("Member added to the family package");
      resetForm();
      await loadCovered();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add member");
    } finally {
      setAdding(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.memberships.delete(deleteTarget.id);
      toast.success("Member removed from the family package");
      setDeleteTarget(null);
      await loadCovered();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove member");
    } finally {
      setDeleting(false);
    }
  };

  // Attach an existing contact to the family — they keep their own plan/billing.
  const linkMember = async (result: any) => {
    setLinkingId(result.id);
    try {
      await api.crm.addFamily(contactId, {
        memberContactId: result.id,
        relation: linkRelation || undefined,
      });
      toast.success("Linked to the family");
      setLinkSearch("");
      setLinkResults([]);
      await loadLinked();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || "Failed to link member");
    } finally {
      setLinkingId(null);
    }
  };

  const confirmUnlink = async () => {
    if (!unlinkTarget) return;
    setUnlinking(true);
    try {
      await api.crm.deleteFamily(unlinkTarget.id);
      toast.success("Member unlinked from the family");
      setUnlinkTarget(null);
      await loadLinked();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || "Failed to unlink member");
    } finally {
      setUnlinking(false);
    }
  };

  // Combined headcount across both kinds of family member.
  const totalCount = covered.length + linked.length;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] gap-0 overflow-hidden p-0 sm:max-w-xl">
        <div className="flex max-h-[90vh] flex-col">
          <DialogHeader className="border-b p-6">
            <DialogTitle>Members covered by this package — {memberName}</DialogTitle>
            <DialogDescription>
              This family has {totalCount} member{totalCount === 1 ? "" : "s"}. Covered
              members get a free membership under this package; linked members keep their
              own plan &amp; billing.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 space-y-5 overflow-y-auto p-6">
            {/* Covered members list — free under the package */}
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Covered by package · free ({covered.length})
              </p>
              {loading ? (
                <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground">
                  Loading…
                </p>
              ) : covered.length === 0 ? (
                <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground">
                  No covered members yet.
                </p>
              ) : (
                <ul className="space-y-2">
                  {covered.map((m) => {
                    const name = coveredLabel(m);
                    return (
                      <li
                        key={m.id}
                        className="flex items-center gap-3 rounded-md border px-3 py-2.5"
                      >
                        <Avatar className="h-8 w-8 shrink-0">
                          <AvatarFallback>
                            {name.charAt(0).toUpperCase() || "?"}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="truncate font-medium">{name}</span>
                            <Badge variant={statusVariant(m.status)}>
                              {m.status || "—"}
                            </Badge>
                            {m.athlete && <Badge variant="outline">Academy</Badge>}
                            {m.notes && <Badge variant="secondary">{m.notes}</Badge>}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {m.plan?.name || "—"}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="destructive"
                          size="icon-sm"
                          onClick={() => setDeleteTarget(m)}
                          title="Remove"
                          aria-label="Remove covered member"
                        >
                          <Trash />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Linked members list — existing people who keep their own plan */}
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Linked · own plan ({linked.length})
              </p>
              {linkedLoading ? (
                <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground">
                  Loading…
                </p>
              ) : linked.length === 0 ? (
                <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground">
                  No linked members yet.
                </p>
              ) : (
                <ul className="space-y-2">
                  {linked.map((link) => {
                    const name = linkedLabel(link);
                    const c = link?.memberContact;
                    const sub = c?.email || c?.phone || "";
                    const relLabel =
                      RELATION_OPTIONS.find((r) => r.value === link.relation)?.label ||
                      (link.relation ? String(link.relation) : null);
                    return (
                      <li
                        key={link.id}
                        className="flex items-center gap-3 rounded-md border px-3 py-2.5"
                      >
                        <Avatar className="h-8 w-8 shrink-0">
                          <AvatarFallback>
                            {name.charAt(0).toUpperCase() || "?"}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="truncate font-medium">{name}</span>
                            {relLabel && <Badge variant="secondary">{relLabel}</Badge>}
                            <Badge variant="outline">Linked · own plan</Badge>
                          </div>
                          {sub && (
                            <p className="truncate text-xs text-muted-foreground">{sub}</p>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="destructive"
                          size="icon-sm"
                          onClick={() => setUnlinkTarget(link)}
                          title="Unlink"
                          aria-label="Unlink member"
                        >
                          <Trash />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Add area — toggle between linking an existing person and creating
                a new covered member. */}
            <div className="space-y-4 border-t pt-5">
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={addMode === "link" ? "default" : "outline"}
                  onClick={() => setAddMode("link")}
                >
                  Link existing
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={addMode === "new" ? "default" : "outline"}
                  onClick={() => setAddMode("new")}
                >
                  Add new
                </Button>
              </div>

              {addMode === "link" ? (
                <div className="space-y-4">
                  <div>
                    <p className="text-sm font-semibold">Link an existing member</p>
                    <p className="text-xs text-muted-foreground">
                      Attach a person who is already a contact. They keep their own plan
                      &amp; billing (or have no plan yet).
                    </p>
                  </div>

                  <Field label="Relation">
                    <SelectField
                      value={linkRelation}
                      onChange={setLinkRelation}
                      options={RELATION_OPTIONS}
                      placeholder="e.g. Child (optional)"
                    />
                  </Field>

                  <Field label="Find a member" htmlFor="fm-link-search">
                    <Input
                      id="fm-link-search"
                      value={linkSearch}
                      onChange={(e) => setLinkSearch(e.target.value)}
                      placeholder="Search by name, email or phone…"
                      autoComplete="off"
                    />
                    {linkSearch.trim() ? (
                      <div className="mt-2 max-h-56 overflow-y-auto rounded-md border">
                        {linkSearching ? (
                          <p className="px-3 py-2 text-sm text-muted-foreground">
                            Searching…
                          </p>
                        ) : linkResults.length === 0 ? (
                          <p className="px-3 py-2 text-sm text-muted-foreground">
                            No matches.
                          </p>
                        ) : (
                          linkResults.map((r) => {
                            const rName =
                              `${r.firstName || ""} ${r.lastName || ""}`.trim() ||
                              "(unnamed)";
                            const rSub = r.email || r.phone || "";
                            const typeBadge = contactTypeBadge(
                              (String(r.type || "").toUpperCase() as Person["contactType"]) ||
                                null,
                            );
                            return (
                              <div
                                key={r.id}
                                className="flex items-center justify-between gap-2 border-b px-3 py-2 last:border-b-0"
                              >
                                <span className="flex min-w-0 flex-col items-start gap-0.5">
                                  <span className="flex items-center gap-2">
                                    <span className="truncate text-sm font-medium">
                                      {rName}
                                    </span>
                                    {typeBadge ? (
                                      <Badge variant={typeBadge.variant}>
                                        {typeBadge.label}
                                      </Badge>
                                    ) : null}
                                  </span>
                                  {rSub ? (
                                    <span className="truncate text-xs text-muted-foreground">
                                      {rSub}
                                    </span>
                                  ) : null}
                                </span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={linkingId != null}
                                  onClick={() => linkMember(r)}
                                >
                                  <Plus />
                                  {linkingId === r.id ? "Linking…" : "Link"}
                                </Button>
                              </div>
                            );
                          })
                        )}
                      </div>
                    ) : null}
                  </Field>
                </div>
              ) : (
                <form onSubmit={addMember} className="space-y-4">
                  <div>
                    <p className="text-sm font-semibold">Add a new member</p>
                    <p className="text-xs text-muted-foreground">
                      They get their own free, active membership under this package.
                      Academy members also get an athlete profile.
                    </p>
                  </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="First name *" htmlFor="fm-first">
                  <Input
                    id="fm-first"
                    required
                    value={form.firstName}
                    onChange={(e) => setField("firstName", e.target.value)}
                  />
                </Field>
                <Field label="Last name *" htmlFor="fm-last">
                  <Input
                    id="fm-last"
                    required
                    value={form.lastName}
                    onChange={(e) => setField("lastName", e.target.value)}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Relation">
                  <SelectField
                    value={form.relation}
                    onChange={(v) => setField("relation", v)}
                    options={RELATION_OPTIONS}
                    placeholder="e.g. Child"
                  />
                </Field>
                <Field label="Gender *">
                  <SelectField
                    value={form.gender}
                    onChange={(v) => setField("gender", v)}
                    options={GENDER_OPTIONS}
                    placeholder="Select gender…"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label={requiresAthlete ? "Date of birth *" : "Date of birth"} htmlFor="fm-dob">
                  <Input
                    id="fm-dob"
                    type="date"
                    value={form.dob}
                    onChange={(e) => setField("dob", e.target.value)}
                  />
                </Field>
                <Field label="Phone" htmlFor="fm-phone">
                  <Input
                    id="fm-phone"
                    value={form.phone}
                    onChange={(e) => setField("phone", e.target.value)}
                    placeholder="05XXXXXXXX"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label={requiresAthlete ? "Email *" : "Email"} htmlFor="fm-email">
                  <Input
                    id="fm-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setField("email", e.target.value)}
                  />
                </Field>
                <Field label="Nationality">
                  <ComboField
                    value={form.nationality}
                    onChange={(v) => setField("nationality", v)}
                    options={NATIONALITY_OPTIONS}
                    placeholder="Select…"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="ID type">
                  <SelectField
                    value={form.idType}
                    onChange={(v) => setField("idType", v)}
                    options={ID_TYPE_OPTIONS}
                  />
                </Field>
                <Field label="ID number" htmlFor="fm-idnum">
                  <Input
                    id="fm-idnum"
                    value={form.idNumber}
                    onChange={(e) => setField("idNumber", e.target.value)}
                    placeholder="e.g. 1234567890"
                  />
                </Field>
              </div>

              <Field label="ID expiry date (optional)" htmlFor="fm-idexpiry">
                <Input
                  id="fm-idexpiry"
                  type="date"
                  value={form.idExpiry}
                  onChange={(e) => setField("idExpiry", e.target.value)}
                />
              </Field>

              <Field label="Service *">
                <ComboField
                  value={form.planId}
                  onChange={(v) => setField("planId", v)}
                  options={planOptions}
                  placeholder={plansLoading ? "Loading services…" : "Select a service…"}
                />
                {selectedPlan && (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {requiresAthlete
                      ? "Academy service — creates an athlete profile."
                      : "Leisure service."}{" "}
                    Covered free under this family package.
                  </p>
                )}
              </Field>

              <div className="flex justify-end">
                <Button type="submit" disabled={adding}>
                  <Plus />
                  {adding ? "Adding…" : "Add member"}
                </Button>
              </div>
                </form>
              )}
            </div>
          </div>

          <DialogFooter className="border-t p-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Done
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Remove covered member"
        description={`Remove ${deleteTarget ? coveredLabel(deleteTarget) : ""} from this family package? Their covered membership will be deleted.`}
        confirmLabel="Remove"
        variant="destructive"
        loading={deleting}
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={!!unlinkTarget}
        onOpenChange={(o) => !o && setUnlinkTarget(null)}
        title="Unlink member"
        description={`Unlink ${unlinkTarget ? linkedLabel(unlinkTarget) : ""} from this family? Their own plan & billing are not affected.`}
        confirmLabel="Unlink"
        variant="destructive"
        loading={unlinking}
        onConfirm={confirmUnlink}
      />
    </Dialog>
  );
}

// ─── Assign Membership dialog ────────────────────────────────────────────────────

function AssignMembershipDialog({
  onClose,
  onCreated,
  initialContact,
}: {
  onClose: () => void;
  onCreated: () => void;
  initialContact?: {
    id: string;
    firstName: string;
    lastName: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    type?: string | null;
    sub?: string;
    linkedAthleteId?: string | null;
  } | null;
}) {
  // ONE common contact search — the chosen PLAN decides whether an athlete is
  // needed (academy plans), so there is no academy/leisure toggle here.
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<any[]>([]);
  // Selected subject is always a CRM contact. linkedAthleteId is present on the
  // contact when it already has an academy athlete profile.
  const [subject, setSubject] = useState<{
    id: string;
    firstName: string;
    lastName: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    type?: string | null;
    sub?: string;
    linkedAthleteId?: string | null;
  } | null>(initialContact ?? null);
  // Duplicate-assign guard — the subject's existing ACTIVE/PENDING memberships.
  // Multiple memberships are allowed, so this is a deliberate confirm, not a block.
  const [existingMemberships, setExistingMemberships] = useState<Membership[]>([]);
  const [checkingExisting, setCheckingExisting] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);

  const [plans, setPlans] = useState<any[]>([]);
  const [planId, setPlanId] = useState("");
  // Extra plans billed together with the primary on one invoice (backend
  // accepts planIds[]; the primary plan alone drives duration/athlete
  // requirement/access groups/QR issuance — extras only add to price).
  const [extraPlanIds, setExtraPlanIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(toDateInput(new Date()));
  const [endDate, setEndDate] = useState("");
  const [notes, setNotes] = useState("");
  const [autoRenew, setAutoRenew] = useState(false);
  // Billing — every paid membership is invoiced; pay in full now, take a deposit
  // (partial payment, balance owed), set up a full instalment plan (auto-computed
  // schedule), issue an open invoice to pay later, send a Tabby/Tamara BNPL
  // pay-link, or record an external BNPL payment by reference.
  const [billingMode, setBillingMode] = useState<
    "now" | "deposit" | "instalment" | "later" | "invoice" | "tabby" | "tamara" | "manual"
  >("now");
  const [depositAmount, setDepositAmount] = useState("");
  // Discount % off the membership plan price (0–100); default empty = no discount.
  const [discountPercent, setDiscountPercent] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentReference, setPaymentReference] = useState("");
  const [bnplProvider, setBnplProvider] = useState<"tabby" | "tamara">("tabby");
  // Instalment-plan agreements: when set, these override the backend's default
  // +7-day due date and record when the signed agreement was executed. Both
  // optional — left blank, behavior is unchanged (dueDate defaults to +7 days,
  // agreementSignedAt stays null).
  const [invoiceDueDate, setInvoiceDueDate] = useState("");
  const [agreementSignedAt, setAgreementSignedAt] = useState("");
  const [installmentSchedule, setInstallmentSchedule] = useState<InstallmentRow[]>([]);
  // "Instalment" billing mode: staff enter these three, and the full schedule
  // (all rows, amounts, dates) is computed automatically — no manual row entry
  // needed. depositAmount doubles as the first instalment's amount here.
  const [instalmentCount, setInstalmentCount] = useState("");
  const [instalmentStartDate, setInstalmentStartDate] = useState("");
  // true once the schedule has been touched by hand after auto-generation, so
  // further edits to count/start-date/first-amount don't clobber a manual tweak.
  const [scheduleManuallyEdited, setScheduleManuallyEdited] = useState(false);

  // Mirrors the billing-total computation in the render block below exactly
  // (computeInvoiceTotals() in invoices.service.ts) — lifted to a memo so the
  // instalment auto-generator effect further down can depend on it.
  const invoiceTotal = useMemo(() => {
    const sp = plans.find((p) => p.id === planId);
    const selectedPlans = [sp, ...extraPlanIds.map((id) => plans.find((p) => p.id === id))].filter(
      (p): p is NonNullable<typeof p> => !!p,
    );
    const price = selectedPlans.reduce((sum, p) => sum + (Number(p.price) || 0), 0);
    const registrationFee = selectedPlans.reduce((sum, p) => sum + (Number(p.registrationFee) || 0), 0);
    if (price <= 0) return 0;
    const VAT_RATE = 15;
    const discountPct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
    const grossLines = price + registrationFee;
    const netBeforeDiscount = Math.round(((grossLines * 100) / (100 + VAT_RATE)) * 100) / 100;
    const priceNet = Math.round(((price * 100) / (100 + VAT_RATE)) * 100) / 100;
    const discountAmt = Math.round(((priceNet * discountPct) / 100) * 100) / 100;
    const subtotal = Math.round((netBeforeDiscount - discountAmt) * 100) / 100;
    const taxAmount = Math.round(((subtotal * VAT_RATE) / 100) * 100) / 100;
    return Math.round((subtotal + taxAmount) * 100) / 100;
  }, [plans, planId, extraPlanIds, discountPercent]);

  // Auto-generate the full instalment schedule whenever the three driving
  // inputs change, while in "instalment" mode and untouched by hand since.
  // Instalment 1 = the agreement start date, at the entered first amount;
  // instalments 2..N fall one calendar month apart, splitting whatever's left
  // evenly (the last row absorbs any rounding remainder so it sums exactly).
  useEffect(() => {
    if (billingMode !== "instalment" || scheduleManuallyEdited) return;
    const count = Math.round(Number(instalmentCount) || 0);
    const first = Number(depositAmount);
    if (count < 2 || !Number.isFinite(first) || first <= 0 || !instalmentStartDate || invoiceTotal <= 0) {
      setInstallmentSchedule([]);
      return;
    }
    const remaining = Math.round((invoiceTotal - first) * 100) / 100;
    const remainingCount = count - 1;
    if (remaining <= 0 || remainingCount <= 0) {
      setInstallmentSchedule([{ description: "Instalment 1", amount: String(first), dueDate: instalmentStartDate }]);
      return;
    }
    const perInstalment = Math.floor((remaining / remainingCount) * 100) / 100;
    const rows: InstallmentRow[] = [{ description: "Instalment 1", amount: String(first), dueDate: instalmentStartDate }];
    let allocated = 0;
    for (let i = 1; i < count; i++) {
      const isLast = i === count - 1;
      const amount = isLast ? Math.round((remaining - allocated) * 100) / 100 : perInstalment;
      allocated = Math.round((allocated + amount) * 100) / 100;
      rows.push({
        description: `Instalment ${i + 1}`,
        amount: String(amount),
        dueDate: addIntervalStr(instalmentStartDate, "month", i),
      });
    }
    setInstallmentSchedule(rows);
    // Fill the (separate, still-editable) invoice due date + agreement date
    // fields from the schedule too — only when empty, so a manual override
    // there is never clobbered. Due date = the NEXT payment after this one.
    setAgreementSignedAt((cur) => cur || instalmentStartDate);
    setInvoiceDueDate((cur) => cur || (rows[1]?.dueDate ?? instalmentStartDate));
  }, [billingMode, instalmentCount, instalmentStartDate, depositAmount, invoiceTotal, scheduleManuallyEdited]);
  // Gateway availability — disables Tabby/Tamara when keys aren't configured.
  const [providers, setProviders] = useState<
    Array<{ provider: "tabby" | "tamara" | "telr"; enabled: boolean }>
  >([]);
  // Pay-link returned by assign for tabby/tamara — shown with a Copy button.
  const [payLink, setPayLink] = useState<{ url: string; provider: string } | null>(null);
  // Day-pass / rental plans (plan.issueQrOnAssign): a QR credential minted in
  // BioStar right after a successful active assign. Kept open in the dialog
  // (same pattern as payLink) so staff can show/screenshot it for the customer.
  // Gated on accesscontrol:manage — the same permission Card Access already
  // requires to touch BioStar, so "has Card Access" and "can issue a QR" stay
  // the same permission everywhere, not something memberships:allocate alone grants.
  const { can } = usePermissions();
  const canIssueQr = can("accesscontrol:manage");
  const relay = useBiostarRelay();
  const [qrIssuing, setQrIssuing] = useState(false);
  const [qrResult, setQrResult] = useState<{
    dataUrl: string;
    cardId: string;
    memberName: string;
    expiresAt?: string | null;
  } | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  // ID capture — writes back to the selected subject before assigning. Required
  // when the chosen member has no ID on file yet (see subjectHasId / needsId).
  const [idType, setIdType] = useState("NATIONAL_ID");
  const [idNumber, setIdNumber] = useState("");
  const [idExpiry, setIdExpiry] = useState("");
  const [idDocumentUrl, setIdDocumentUrl] = useState("");
  const [idUploading, setIdUploading] = useState(false);
  // null = not checked yet; false = member has NO ID on file (capture required).
  const [subjectHasId, setSubjectHasId] = useState<boolean | null>(null);
  // Athlete provisioning fields — only used for academy plans where the chosen
  // contact has no linked athlete yet.
  const [athleteDob, setAthleteDob] = useState("");
  const [athletePosition, setAthletePosition] = useState("MIDFIELDER");
  const [athleteJersey, setAthleteJersey] = useState("");
  const [athleteNationality, setAthleteNationality] = useState("");
  // Email for the athlete login when the contact has none on file (saved onto
  // the contact before the athlete is provisioned).
  const [athleteEmail, setAthleteEmail] = useState("");
  // Optional assigned PT trainer — any staff member, sent as trainerId.
  const [trainerId, setTrainerId] = useState("");
  const [coaches, setCoaches] = useState<any[]>([]);
  // Optional sales rep credited with the sale — any staff member, sent as
  // salesUserId (drives the salesperson report + Zoho salesperson_name mirror).
  const [salesUserId, setSalesUserId] = useState("");
  const [staff, setStaff] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Load plans once (few of them — fine to fetch all).
  useEffect(() => {
    (async () => {
      try {
        const pRes = await api.plans.list({ limit: 1000, isActive: true });
        setPlans(Array.isArray(pRes) ? pRes : (pRes as any)?.data || []);
      } catch (err: any) {
        toast.error(err?.message || "Failed to load plans");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Load the staff pool once when the dialog opens — the low-privilege
  // directory (any authenticated staff can call it, unlike the admin-gated
  // /users list) so ordinary staff can search for a trainer or sales rep.
  useEffect(() => {
    api.users
      .directory()
      .then((res: any) => {
        const rows = Array.isArray(res) ? res : res?.data || [];
        setStaff(rows);
        // Any staff member can be the assigned trainer (see the trainer filter above).
        setCoaches(rows);
      })
      .catch(() => {
        setStaff([]);
        setCoaches([]);
      });
  }, []);

  // Which BNPL gateways are configured — Tabby/Tamara options are disabled
  // (hint: add keys in Settings) when their provider is not enabled.
  useEffect(() => {
    api.payments
      .providers()
      .then((res) => setProviders(Array.isArray(res) ? res : []))
      .catch(() => setProviders([]));
  }, []);

  // When a subject is picked, look up their existing memberships so we can warn
  // before assigning a second active/pending one. Covers both the contact and
  // its linked athlete (academy memberships are tied to the athlete). Clears
  // whenever the subject changes (including back to none).
  useEffect(() => {
    setExistingMemberships([]);
    setConfirmDuplicate(false);
    setSubjectHasId(null);
    setIdNumber("");
    setIdType("NATIONAL_ID");
    setIdExpiry("");
    if (!subject?.id) {
      setCheckingExisting(false);
      return;
    }
    let cancelled = false;
    setCheckingExisting(true);
    (async () => {
      try {
        const calls: Promise<any>[] = [
          api.memberships.list({ crmContactId: subject.id, limit: 50 }),
        ];
        if (subject.linkedAthleteId)
          calls.push(api.memberships.list({ athleteId: subject.linkedAthleteId, limit: 50 }));
        const resList = await Promise.all(calls);
        const list: Membership[] = resList.flatMap((r) =>
          Array.isArray(r) ? r : (r as any)?.data || [],
        );
        if (!cancelled) setExistingMemberships(list);
        // Does this member already have an ID on file? (contact, or linked athlete)
        const contact = (await api.crm.get(subject.id).catch(() => null)) as any;
        let hasId = !!(contact?.nationalId || contact?.idDocumentUrl);
        // Seed the ID inputs from the saved record so the member's existing ID shows
        // (and can be edited in place), instead of an empty field.
        let expiry: string | null | undefined = contact?.idExpiry;
        let idNum: string = contact?.nationalId || "";
        let idTyp: string = contact?.idType || "";
        if (subject.linkedAthleteId && (!hasId || !idNum)) {
          const ath = (await api.athletes.get(subject.linkedAthleteId).catch(() => null)) as any;
          if (ath) {
            hasId = hasId || !!(ath.idNumber || ath.idDocumentUrl);
            if (!idNum && ath.idNumber) idNum = ath.idNumber;
            if (!idTyp && ath.idType) idTyp = ath.idType;
            if (!expiry && ath.idExpiry) expiry = ath.idExpiry;
          }
        }
        if (!cancelled) {
          setSubjectHasId(hasId);
          if (idNum) setIdNumber(idNum);
          if (idTyp) setIdType(idTyp);
          if (expiry) setIdExpiry(toDateInputValue(expiry));
        }
      } catch {
        // Non-fatal — if the lookup fails we simply skip the warning.
        if (!cancelled) setExistingMemberships([]);
      } finally {
        if (!cancelled) setCheckingExisting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [subject]);

  // Debounced server-side contact search (~300ms) — one search over all contacts.
  useEffect(() => {
    const term = search.trim();
    if (!term) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const handle = setTimeout(async () => {
      try {
        const res = await api.crm.list({ q: term, limit: 20 });
        const list = Array.isArray(res) ? res : (res as any)?.data || [];
        setResults(list);
      } catch (err: any) {
        toast.error(err?.message || "Search failed");
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [search]);

  const dateError = planId
    ? assignDateError(startDate, endDate, [planId, ...extraPlanIds].map((id) => plans.find((p) => p.id === id)))
    : null;

  // A different plan must not inherit the previous plan's end date.
  useEffect(() => {
    setEndDate("");
  }, [planId]);

  // Auto-fill end date when plan changes if it has durationDays
  useEffect(() => {
    if (!planId || !startDate) return;
    const plan = plans.find((p) => p.id === planId);
    if (plan?.durationDays) {
      const start = new Date(startDate);
      if (!Number.isNaN(start.getTime())) {
        const end = new Date(start);
        end.setDate(end.getDate() + Number(plan.durationDays));
        setEndDate(toDateInput(end));
      }
    }
  }, [planId, startDate, plans]);

  const subjectLabel = (r: any) => {
    const name = `${r.firstName || ""} ${r.lastName || ""}`.trim() || r.name || "(unnamed)";
    const sub = r.email || r.phone || "";
    return { name, sub };
  };

  // The chosen plan drives athlete provisioning: academy plans (requiresAthlete)
  // must be tied to an athlete. Reuse the contact's linked athlete if it has one;
  // otherwise capture details to provision a new athlete profile.
  const selectedPlan = plans.find((p) => p.id === planId);
  const requiresAthlete = !!selectedPlan?.requiresAthlete;
  const linkedAthleteId = subject?.linkedAthleteId;
  const needsAthleteDetails = requiresAthlete && !linkedAthleteId;

  // Existing memberships that already grant (ACTIVE) or will grant (PENDING)
  // access — these drive the duplicate-assign confirm.
  const activeOrPending = existingMemberships.filter((m) =>
    ["ACTIVE", "PENDING"].includes(String(m.status || "").toUpperCase()),
  );
  const needsDuplicateConfirm = activeOrPending.length > 0;
  // Every member must have an ID on file — when the chosen member has none, force
  // ID capture (number + document) here before a plan can be assigned.
  const needsId = !!subject && subjectHasId === false;

  const uploadIdDoc = async (file?: File) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("File too large — keep it under 10 MB");
      return;
    }
    setIdUploading(true);
    try {
      const { url } = await uploadFile(file, {
        folder: "members/kyc",
        category: file.type.startsWith("image/")
          ? "image"
          : file.type === "application/pdf"
            ? "pdf"
            : "file",
      });
      setIdDocumentUrl(url);
      toast.success("ID document uploaded");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIdUploading(false);
    }
  };

  // Mint a fresh BioStar QR credential for a just-activated membership and render
  // it as an image. Only called when the plan has issueQrOnAssign — best-effort:
  // a QR failure never blocks or unwinds the (already-successful) membership
  // assign, it just surfaces the error next to where the QR would have shown.
  const issueQr = async (
    subjectKind: "ATHLETE" | "CRM_CONTACT",
    subjectId: string,
    memberName: string,
    endDate: string | null | undefined,
  ) => {
    if (!canIssueQr) {
      setQrError(
        "The membership was assigned, but issuing a QR credential needs the Card Access permission — ask someone with that permission to issue it from Card Access.",
      );
      return;
    }
    if (!relay.relayUrl || !relay.online) {
      setQrError(
        "BioStar relay is offline — the membership was assigned, but no QR was issued. Issue one later from Card Access once the relay is back online.",
      );
      return;
    }
    setQrIssuing(true);
    setQrError(null);
    try {
      const result = await issueQrCredential({
        relayUrl: relay.relayUrl,
        name: memberName,
        userId: stableUserId(subjectKind, subjectId),
        accessGroupIds: Array.isArray(selectedPlan?.accessDoorIds)
          ? selectedPlan!.accessDoorIds!.map(String)
          : [],
        expiry: endDate,
      });
      if (!result.qrCardId) {
        setQrError(result.steps.find((s) => !s.ok)?.message || "Failed to issue QR credential");
        return;
      }
      const dataUrl = await QRCode.toDataURL(result.qrCardId, { width: 320, margin: 2 });
      setQrResult({ dataUrl, cardId: result.qrCardId, memberName, expiresAt: endDate });
      const failed = result.steps.find((s) => !s.ok);
      if (failed) {
        toast.error(`QR issued, but ${failed.label.toLowerCase()} failed: ${failed.message}`);
      } else {
        toast.success("QR credential issued");
      }
      // Best-effort: log to the contact + email the QR. Never blocks the
      // already-issued credential — BioStar itself doesn't need this to succeed.
      api.accessControl
        .notifyQrIssued(subjectKind, subjectId, {
          planName: selectedPlan?.name,
          cardId: result.qrCardId,
          expiresAt: endDate,
        })
        .then((n) => {
          if (n.emailSent) toast.success("QR emailed to the member");
          if (n.pushedToApp) toast.success("QR pushed to the member's Vision7 app");
        })
        .catch(() => undefined);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : "Failed to issue QR credential");
    } finally {
      setQrIssuing(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject?.id) {
      toast.error("Select a contact");
      return;
    }
    if (!planId) {
      toast.error("Plan is required");
      return;
    }
    if (dateError) {
      toast.error(dateError);
      document.getElementById("am-end")?.focus();
      return;
    }
    // Academy plans need a complete athlete profile when the contact has none yet.
    if (needsAthleteDetails) {
      if (!athleteDob) {
        toast.error("Date of birth is required to create the athlete profile.");
        return;
      }
      if (!athleteJersey.trim()) {
        toast.error("Jersey number is required to create the athlete profile.");
        return;
      }
      if (!athletePosition) {
        toast.error("Pick a playing position for the athlete.");
        return;
      }
      if (!subject?.email && !athleteEmail.trim()) {
        toast.error("An email is required for the athlete profile (it becomes their app login).");
        return;
      }
    }
    // ID is mandatory when the member has none on file yet.
    if (needsId && (!idNumber.trim() || !idDocumentUrl)) {
      toast.error(
        "This member has no ID on file — enter the ID number and upload the ID document to assign a plan.",
      );
      return;
    }
    // Multiple memberships are allowed, but assigning a second active/pending one
    // must be deliberate — require the confirm checkbox first.
    if (needsDuplicateConfirm && !confirmDuplicate) {
      toast.error(`${subject.name} already has an active/pending membership — tick the box to add another.`);
      return;
    }
    const primaryPrice = Number(selectedPlan?.price) || 0;
    const extrasPrice = extraPlanIds.reduce(
      (sum, id) => sum + (Number(plans.find((p) => p.id === id)?.price) || 0),
      0,
    );
    const price = primaryPrice + extrasPrice; // combined: every check below is about the invoice total

    // Validate the deposit/first-instalment before any network call: must be
    // > 0 and < the real invoice total (kit fee + VAT included) — validating
    // against the raw plan `price` instead would wrongly reject a legitimate
    // amount that exceeds the plan price but is still less than the total.
    const depositNum = Number(depositAmount);
    if (price > 0 && (billingMode === "deposit" || billingMode === "instalment")) {
      if (!Number.isFinite(depositNum) || depositNum <= 0 || depositNum >= invoiceTotal) {
        toast.error(`Amount must be greater than 0 and less than ${formatSAR(invoiceTotal)}`);
        return;
      }
    }
    if (price > 0 && billingMode === "instalment") {
      if (Math.round(Number(instalmentCount) || 0) < 2) {
        toast.error("Enter at least 2 instalments.");
        return;
      }
      if (!instalmentStartDate) {
        toast.error("Enter the agreement start date.");
        return;
      }
    }
    // Instalment schedule rows: every row must be fully filled in (a half-typed
    // row would silently vanish server-side otherwise) — validated up front so
    // the error is immediate rather than a failed network round-trip.
    const scheduleForSubmit = installmentSchedule
      .filter((r) => r.description.trim() || r.amount.trim() || r.dueDate.trim())
      .map((r) => ({
        description: r.description.trim(),
        amount: Number(r.amount),
        dueDate: r.dueDate,
      }));
    for (const row of scheduleForSubmit) {
      if (!row.description || !Number.isFinite(row.amount) || row.amount <= 0 || !row.dueDate) {
        toast.error("Every instalment schedule row needs a description, amount, and due date — remove any incomplete rows.");
        return;
      }
    }
    // Pay-link modes need their gateway configured (keys in Settings).
    const payLinkGateway = payLinkGatewayFor(billingMode);
    if (price > 0 && payLinkGateway) {
      if (!providers.find((p) => p.provider === payLinkGateway)?.enabled) {
        toast.error(`${GATEWAY_LABEL[payLinkGateway]} is not configured. Add the keys in Settings.`);
        return;
      }
    }
    // Manual BNPL reference requires the reference text.
    if (price > 0 && billingMode === "manual" && !paymentReference.trim()) {
      toast.error("Enter the BNPL payment reference.");
      return;
    }

    setSaving(true);
    // Billing payload differs by mode:
    //  - paid (free or "now") → payNow:true records payment + activates
    //  - deposit              → depositAmount records a partial payment, membership stays PENDING
    //  - later / tabby / tamara → paymentMethod only; backend returns a payLink
    //                             ("later" is the card option, backed by Telr)
    //  - manual               → manual-reference + bnplProvider + paymentReference
    // Discount % off the membership plan price (0–100). Backend applies
    // round(price * pct / 100) as the invoice discount; sent on every mode.
    const discountPct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
    const billingFields: Record<string, unknown> =
      price <= 0
        ? { payNow: true, paymentMethod, discountPercent: discountPct }
        : billingMode === "deposit" || billingMode === "instalment"
          ? {
              payNow: false,
              depositAmount: depositNum,
              paymentMethod,
              paymentReference: paymentReference.trim() || undefined,
              discountPercent: discountPct,
            }
          : payLinkGateway
            ? { paymentMethod: payLinkGateway, discountPercent: discountPct }
            : billingMode === "manual"
              ? {
                  paymentMethod: "manual-reference",
                  bnplProvider,
                  paymentReference: paymentReference.trim(),
                  discountPercent: discountPct,
                }
              : {
                  payNow: billingMode === "now",
                  paymentMethod,
                  paymentReference: paymentReference.trim() || undefined,
                  discountPercent: discountPct,
                };
    // Instalment-agreement overrides — apply on every billing mode, not just
    // deposit: a "pay later" invoice can equally be tied to a signed agreement
    // with its own due date. Left blank, the backend's default (+7 days,
    // no agreement date) is unchanged.
    if (invoiceDueDate) billingFields.dueDate = invoiceDueDate;
    if (agreementSignedAt) billingFields.agreementSignedAt = agreementSignedAt;
    if (scheduleForSubmit.length) billingFields.installmentSchedule = scheduleForSubmit;
    const isPayLinkMode = !!payLinkGateway;
    const payLinkLabel = payLinkGateway ? GATEWAY_LABEL[payLinkGateway] : "Pay";
    try {
      let res: any;
      let qrSubject: { subjectKind: "ATHLETE" | "CRM_CONTACT"; subjectId: string } | null = null;
      if (needsAthleteDetails) {
        // Academy plan + contact has no athlete: provision the athlete (creates a
        // user login + auto-links the CRM contact), then bill via athleteId.
        const prov = await provisionAthleteForContact({
          contact: subject,
          email: athleteEmail,
          payload: {
            firstName: subject.firstName,
            lastName: subject.lastName,
            phone: subject.phone,
            dob: new Date(athleteDob).toISOString(),
            position: athletePosition,
            jerseyNumber: Number(athleteJersey) || 0,
            nationality: athleteNationality.trim() || undefined,
            idType: idNumber.trim() ? idType : undefined,
            idNumber: idNumber.trim() || undefined,
            idExpiry: idExpiry || null,
            idDocumentUrl: idDocumentUrl || undefined,
          },
        });
        if (prov.reused) {
          toast.info(
            prov.linkedElsewhereId
              ? "An athlete profile already existed for this email (linked to another contact record) — reused it. Merge the duplicate contacts when convenient."
              : "An athlete profile already existed for this email — reused it and linked the contact.",
          );
        }
        res = await api.memberships.assign({
          athleteId: prov.athleteId,
          planId,
          planIds: [planId, ...extraPlanIds],
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          notes: notes?.trim() || undefined,
          autoRenew: !!autoRenew,
          trainerId: trainerId || undefined,
          salesUserId: salesUserId || undefined,
          ...billingFields,
        });
        qrSubject = { subjectKind: "ATHLETE", subjectId: prov.athleteId };
        const memStatus = res?.membership?.status;
        if (isPayLinkMode) {
          /* pay-link toast handled below */
        } else if (price <= 0) toast.success("Athlete profile created — membership activated (free plan)");
        else if (billingMode === "manual")
          toast.success("Athlete profile created — BNPL reference recorded");
        else if (billingMode === "deposit")
          toast.success("Athlete profile created — deposit recorded, balance owed, membership pending");
        else if (billingMode === "instalment")
          toast.success("Athlete profile created — instalment plan set up, first payment recorded");
        else if (memStatus === "ACTIVE")
          toast.success("Athlete profile created + membership active — they can log into the platform");
        else toast.success("Athlete profile created — invoice raised, membership pending until paid");
      } else if (requiresAthlete && linkedAthleteId) {
        // Academy plan, contact already has an athlete — bill via athleteId.
        if (idNumber.trim() || idDocumentUrl || idExpiry) {
          await api.athletes.update(linkedAthleteId, {
            ...(idNumber.trim() ? { idType, idNumber: idNumber.trim() } : {}),
            ...(idDocumentUrl ? { idDocumentUrl } : {}),
            ...(idExpiry ? { idExpiry } : {}),
          });
        }
        res = await api.memberships.assign({
          athleteId: linkedAthleteId,
          planId,
          planIds: [planId, ...extraPlanIds],
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          notes: notes?.trim() || undefined,
          autoRenew: !!autoRenew,
          trainerId: trainerId || undefined,
          salesUserId: salesUserId || undefined,
          ...billingFields,
        });
        qrSubject = { subjectKind: "ATHLETE", subjectId: linkedAthleteId };
        const memStatus = res?.membership?.status;
        if (isPayLinkMode) {
          /* pay-link toast handled below */
        } else if (price <= 0) toast.success("Free plan assigned — membership activated");
        else if (billingMode === "manual")
          toast.success("BNPL reference recorded — invoice raised against the membership");
        else if (billingMode === "deposit")
          toast.success("Deposit recorded — balance owed, membership pending until paid in full");
        else if (billingMode === "instalment")
          toast.success("Instalment plan set up — first payment recorded, balance owed until paid in full");
        else if (memStatus === "ACTIVE") toast.success("Payment recorded — membership activated");
        else toast.success("Invoice raised — membership pending until paid");
      } else {
        // Leisure plan (no athlete needed) — bill directly to the CRM contact.
        if (idNumber.trim() || idDocumentUrl || idExpiry) {
          await api.crm.update(subject.id, {
            ...(idNumber.trim() ? { idType, nationalId: idNumber.trim() } : {}),
            ...(idDocumentUrl ? { idDocumentUrl } : {}),
            ...(idExpiry ? { idExpiry } : {}),
          });
        }
        res = await api.memberships.assign({
          crmContactId: subject.id,
          planId,
          planIds: [planId, ...extraPlanIds],
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          notes: notes?.trim() || undefined,
          autoRenew: !!autoRenew,
          trainerId: trainerId || undefined,
          salesUserId: salesUserId || undefined,
          ...billingFields,
        });
        qrSubject = { subjectKind: "CRM_CONTACT", subjectId: subject.id };
        const memStatus = res?.membership?.status;
        if (isPayLinkMode) {
          /* pay-link toast handled below */
        } else if (price <= 0) toast.success("Free plan assigned — membership activated");
        else if (billingMode === "manual")
          toast.success("BNPL reference recorded — invoice raised against the membership");
        else if (billingMode === "deposit")
          toast.success("Deposit recorded — balance owed, membership pending until paid in full");
        else if (billingMode === "instalment")
          toast.success("Instalment plan set up — first payment recorded, balance owed until paid in full");
        else if (memStatus === "ACTIVE") toast.success("Payment recorded — membership activated");
        else toast.success("Invoice raised — membership pending until paid");
      }
      // Day-pass / rental plans: mint the QR now that the membership is genuinely
      // active (never for PENDING — deposit/invoice/BNPL modes haven't paid yet).
      const willIssueQr = !!(selectedPlan?.issueQrOnAssign && res?.membership?.status === "ACTIVE" && qrSubject);
      if (willIssueQr && qrSubject) {
        await issueQr(qrSubject.subjectKind, qrSubject.subjectId, subject.name, res.membership.endDate);
      }
      // Pay-link / QR modes: keep the dialog open so staff can copy the link or
      // see/screenshot the QR. Other modes close immediately via onCreated().
      if (isPayLinkMode && res?.payLink?.url) {
        setPayLink({ url: res.payLink.url, provider: res.payLink.provider || billingMode });
        toast.success(`${payLinkLabel} pay-link created`);
      } else if (!willIssueQr) {
        onCreated();
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to assign membership");
    } finally {
      setSaving(false);
    }
  };

  const planOptions = plans.map((p) => ({
    value: p.id,
    label: `${p.name}${p.price != null ? ` — ${formatSAR(p.price)}` : ""}`,
  }));

  // Trainer pool as combobox options (all staff), with a blank "none" entry at the top.
  const trainerOptions = [
    { value: "", label: "— none —" },
    ...coaches.map((c) => ({ value: c.id, label: c.name || c.email || "(unnamed)" })),
  ];
  // Any staff member as combobox options — sales rep credited with the sale.
  const salesOptions = [
    { value: "", label: "— none —" },
    ...staff.map((u) => ({ value: u.id, label: u.name || u.email || "(unnamed)" })),
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <form onSubmit={submit} className="flex max-h-[90vh] flex-col">
          <DialogHeader className="border-b p-6">
            <DialogTitle>Assign Membership</DialogTitle>
            <DialogDescription>
              Search any contact and assign a plan — academy plans create or reuse an athlete automatically.
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="p-10 text-center text-muted-foreground">Loading…</div>
          ) : (
            <div className="flex-1 overflow-y-auto p-6">
              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
              {/* Searchable contact picker — one search over all contacts. The
                  chosen plan decides whether an athlete is created/used. */}
              <div className="sm:col-span-2">
              <Field label="Member / contact *" htmlFor="am-subject-search">
                {subject ? (
                  <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/40 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{subject.name}</p>
                      {subject.sub ? (
                        <p className="truncate text-xs text-muted-foreground">{subject.sub}</p>
                      ) : null}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSubject(null);
                        setSearch("");
                        setResults([]);
                      }}
                    >
                      Change
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Input
                      id="am-subject-search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search members by name, email or phone…"
                      autoComplete="off"
                    />
                    {search.trim() ? (
                      <div className="max-h-48 overflow-y-auto rounded-md border">
                        {searching ? (
                          <p className="px-3 py-2 text-sm text-muted-foreground">Searching…</p>
                        ) : results.length === 0 ? (
                          <p className="px-3 py-2 text-sm text-muted-foreground">No matches.</p>
                        ) : (
                          results.map((r) => {
                            const { name, sub } = subjectLabel(r);
                            const typeBadge = contactTypeBadge(
                              (String(r.type || "").toUpperCase() as Person["contactType"]) || null,
                            );
                            return (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => {
                                  setSubject({
                                    id: r.id,
                                    firstName: r.firstName || "",
                                    lastName: r.lastName || "",
                                    name,
                                    email: r.email ?? null,
                                    phone: r.phone ?? null,
                                    type: r.type ?? null,
                                    sub,
                                    linkedAthleteId: r.linkedAthleteId ?? null,
                                  });
                                  setResults([]);
                                }}
                                className="flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left last:border-b-0 hover:bg-muted/50"
                              >
                                <span className="flex min-w-0 flex-col items-start gap-0.5">
                                  <span className="truncate text-sm font-medium">{name}</span>
                                  {sub ? (
                                    <span className="truncate text-xs text-muted-foreground">{sub}</span>
                                  ) : null}
                                </span>
                                {typeBadge ? (
                                  <Badge variant={typeBadge.variant}>{typeBadge.label}</Badge>
                                ) : null}
                              </button>
                            );
                          })
                        )}
                      </div>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      Search any contact — pick a plan; academy plans will create/use an athlete automatically.
                    </p>
                  </div>
                )}
              </Field>
              </div>

              {/* Duplicate-assign warning — a person CAN hold multiple
                  memberships, so this is a deliberate confirm, not a hard block. */}
              {subject && needsDuplicateConfirm && (
                <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm sm:col-span-2">
                  <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                    <Warning className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      <strong>{subject.name}</strong> already has an active/pending membership
                      {activeOrPending[0]?.plan?.name ? ` — ${activeOrPending[0].plan.name}` : ""}
                      {activeOrPending.length > 1 ? ` (+${activeOrPending.length - 1} more)` : ""}.
                      Assigning another will add to it.
                    </span>
                  </p>
                  <div className="flex items-center gap-3">
                    <Switch
                      id="am-confirm-duplicate"
                      checked={confirmDuplicate}
                      onCheckedChange={(v) => setConfirmDuplicate(!!v)}
                    />
                    <Label htmlFor="am-confirm-duplicate">Add another membership anyway</Label>
                  </div>
                </div>
              )}
              {subject && checkingExisting && (
                <p className="text-xs text-muted-foreground sm:col-span-2">Checking existing memberships…</p>
              )}

              <div className="sm:col-span-2">
              <Field label="Plan *">
                <SelectField
                  value={planId}
                  onChange={setPlanId}
                  options={planOptions}
                  placeholder="Select plan…"
                />
              </Field>
              <Field label="Additional plans (optional)">
                <SelectField
                  value=""
                  onChange={(v) => {
                    if (v && v !== planId && !extraPlanIds.includes(v)) setExtraPlanIds((prev) => [...prev, v]);
                  }}
                  options={planOptions.filter((o) => o.value !== planId && !extraPlanIds.includes(o.value))}
                  placeholder="Add another plan…"
                />
                {extraPlanIds.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {extraPlanIds.map((id) => {
                      const pl = plans.find((p) => p.id === id);
                      return (
                        <span key={id} className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-1 text-xs">
                          {pl?.name || id}
                          <button
                            type="button"
                            aria-label="Remove plan"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => setExtraPlanIds((prev) => prev.filter((x) => x !== id))}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </Field>
              </div>

              {/* ID note spans full width; the four ID Fields below sit
                  directly in the outer grid as their own cells. */}
              <div className="space-y-3 sm:col-span-2">
                {needsId ? (
                  <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    This member has no ID on file — an ID number <strong>and</strong> ID
                    document are required to assign a plan.
                  </p>
                ) : subjectHasId === true ? (
                  <p className="text-xs text-muted-foreground">
                    ✓ ID already on file — update below only if needed (optional).
                  </p>
                ) : null}
              </div>
              <Field label="ID type">
                <SelectField
                  value={idType}
                  onChange={setIdType}
                  options={ID_TYPE_OPTIONS}
                />
              </Field>
              <Field label={needsId ? "ID number *" : "ID number"} htmlFor="am-idnum">
                <Input
                  id="am-idnum"
                  className="font-mono"
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  placeholder="e.g. 1234567890"
                />
              </Field>
              <Field label="ID expiry date (optional)" htmlFor="am-idexpiry">
                <Input
                  id="am-idexpiry"
                  type="date"
                  value={idExpiry}
                  onChange={(e) => setIdExpiry(e.target.value)}
                />
              </Field>
              <Field
                label={needsId ? "ID document (image or PDF) *" : "ID document (image or PDF)"}
              >
                <KycUploadInput
                  busy={idUploading}
                  url={idDocumentUrl}
                  onSelect={(file) => uploadIdDoc(file)}
                  onClear={() => setIdDocumentUrl("")}
                />
              </Field>

              <Field label="Start date" htmlFor="am-start">
                <Input
                  id="am-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </Field>
              <Field label="End date" htmlFor="am-end">
                <Input
                  id="am-end"
                  type="date"
                  min={startDate || undefined}
                  aria-invalid={!!dateError}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
                {dateError && <p className="mt-1 text-xs text-destructive">{dateError}</p>}
              </Field>

              <Field label="Assigned trainer (PT)">
                <ComboField
                  value={trainerId}
                  onChange={setTrainerId}
                  options={trainerOptions}
                  placeholder="Select trainer…"
                />
              </Field>

              <Field label="Sales person (optional)">
                <ComboField
                  value={salesUserId}
                  onChange={setSalesUserId}
                  options={salesOptions}
                  placeholder="Select sales person…"
                />
              </Field>

              <div className="flex items-center gap-3">
                <Switch id="am-autorenew" checked={autoRenew} onCheckedChange={(v) => setAutoRenew(!!v)} />
                <Label htmlFor="am-autorenew">Auto-renew at end date</Label>
              </div>

              <div className="sm:col-span-2">
              <Field label="Notes" htmlFor="am-notes">
                <Textarea
                  id="am-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Internal notes (optional)"
                />
              </Field>
              </div>

              {/* Billing — every membership is billed; no free passes. */}
              <div className="sm:col-span-2">
              {planId
                ? (() => {
                    const sp = plans.find((p) => p.id === planId);
                    // price/registrationFee sum across the primary plan + any extras — mirrors
                    // plansOrdered.reduce(...) in invoices.service.ts's assignMembership, which
                    // already combines every selected plan's price into one discount/VAT base.
                    const selectedPlans = [sp, ...extraPlanIds.map((id) => plans.find((p) => p.id === id))].filter(
                      (p): p is NonNullable<typeof p> => !!p,
                    );
                    const price = selectedPlans.reduce((sum, p) => sum + (Number(p.price) || 0), 0);
                    if (price <= 0) {
                      return (
                        <div className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
                          Free plan — no payment required. The membership activates immediately.
                        </div>
                      );
                    }
                    const registrationFee = selectedPlans.reduce((sum, p) => sum + (Number(p.registrationFee) || 0), 0);
                    // Mirrors computeInvoiceTotals() in invoices.service.ts exactly: catalog
                    // prices are VAT-inclusive; the discount is a % of the plan price's
                    // VAT-exclusive net (the registration/kit fee is never discounted); VAT
                    // is added back on the discounted taxable base. Deposit quick-picks below
                    // use this real total, not the raw sticker price — otherwise a discounted
                    // or fee-bearing plan produces a deposit that doesn't match what actually
                    // gets invoiced.
                    const VAT_RATE = 15;
                    const discountPct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
                    const grossLines = price + registrationFee;
                    const netBeforeDiscount = Math.round(((grossLines * 100) / (100 + VAT_RATE)) * 100) / 100;
                    const priceNet = Math.round(((price * 100) / (100 + VAT_RATE)) * 100) / 100;
                    // Derived as the remainder (not its own independent rounding of registrationFee)
                    // so priceNet + registrationFeeNet reconciles exactly with netBeforeDiscount for display.
                    const registrationFeeNet = Math.round((netBeforeDiscount - priceNet) * 100) / 100;
                    const discountAmt = Math.round(((priceNet * discountPct) / 100) * 100) / 100;
                    const subtotal = Math.round((netBeforeDiscount - discountAmt) * 100) / 100;
                    const taxAmount = Math.round(((subtotal * VAT_RATE) / 100) * 100) / 100;
                    const total = Math.round((subtotal + taxAmount) * 100) / 100;
                    const tabbyEnabled = providers.find((p) => p.provider === "tabby")?.enabled ?? false;
                    const tamaraEnabled = providers.find((p) => p.provider === "tamara")?.enabled ?? false;
                    const bnplDisabled: Record<string, boolean> = { tabby: !tabbyEnabled, tamara: !tamaraEnabled };
                    return (
                      <div className="space-y-3 rounded-md border p-3">
                        <span className="text-sm font-medium">Billing — {formatSAR(price)}</span>
                        <div className="grid grid-cols-3 gap-2">
                          {(
                            [
                              { v: "now", label: "Pay in full now" },
                              { v: "deposit", label: "Take a deposit" },
                              { v: "instalment", label: "Instalment plan" },
                              { v: "later", label: "Invoice + card pay-link" },
                              { v: "invoice", label: "Invoice only (pay later)" },
                              { v: "tabby", label: "Tabby (pay-link)" },
                              { v: "tamara", label: "Tamara (pay-link)" },
                              { v: "manual", label: "Manual BNPL reference" },
                            ] as const
                          ).map((m) => {
                            const disabled = bnplDisabled[m.v] === true;
                            return (
                              <button
                                key={m.v}
                                type="button"
                                disabled={disabled}
                                title={disabled ? "Add keys in Settings" : undefined}
                                onClick={() => setBillingMode(m.v)}
                                className={`rounded-md border px-3 py-2 text-sm ${billingMode === m.v ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted/50"} disabled:cursor-not-allowed disabled:opacity-50`}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                        {(billingMode === "tabby" || billingMode === "tamara") &&
                          bnplDisabled[billingMode] && (
                            <p className="text-xs text-muted-foreground">Add keys in Settings.</p>
                          )}
                        {/* Discount % — off the membership plan price (not the registration/kit fee). */}
                        <Field label="Discount % (optional)" htmlFor="assign-discount">
                          <Input
                            id="assign-discount"
                            type="number"
                            min={0}
                            max={100}
                            step={0.1}
                            value={discountPercent}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === "") return setDiscountPercent("");
                              const clamped = Math.min(100, Math.max(0, Number(raw) || 0));
                              setDiscountPercent(String(clamped));
                            }}
                            placeholder="0"
                          />
                          <div className="mt-2 space-y-0.5 rounded-md border bg-muted/30 p-2 text-xs text-muted-foreground">
                            <div className="flex justify-between">
                              <span>Membership price (excl. VAT)</span>
                              <span>{formatSAR(priceNet)}</span>
                            </div>
                            {discountPct > 0 && (
                              <div className="flex justify-between">
                                <span>Discount ({discountPct}%, on VAT-exclusive price)</span>
                                <span>− {formatSAR(discountAmt)}</span>
                              </div>
                            )}
                            {registrationFee > 0 && (
                              <div className="flex justify-between">
                                <span>Registration/kit fee (not discounted, excl. VAT)</span>
                                <span>{formatSAR(registrationFeeNet)}</span>
                              </div>
                            )}
                            <div className="flex justify-between">
                              <span>VAT (15%)</span>
                              <span>{formatSAR(taxAmount)}</span>
                            </div>
                            <div className="flex justify-between font-medium text-foreground">
                              <span>Amount to invoice</span>
                              <span>{formatSAR(total)}</span>
                            </div>
                          </div>
                        </Field>
                        {/* Instalment agreement overrides — optional on every billing mode.
                            Left blank: due date defaults to +7 days, no agreement date is stored. */}
                        <div className="grid grid-cols-2 gap-3">
                          <Field label="Invoice due date (optional)" htmlFor="assign-due-date">
                            <Input
                              id="assign-due-date"
                              type="date"
                              value={invoiceDueDate}
                              onChange={(e) => setInvoiceDueDate(e.target.value)}
                            />
                          </Field>
                          <Field label="Agreement signed date (optional)" htmlFor="assign-agreement-date">
                            <Input
                              id="assign-agreement-date"
                              type="date"
                              value={agreementSignedAt}
                              onChange={(e) => setAgreementSignedAt(e.target.value)}
                            />
                          </Field>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Set these to match the customer&apos;s signed instalment agreement — e.g. the
                          first instalment&apos;s due date. Leave blank for a standard invoice (due in 7
                          days, no agreement date recorded). Both stay editable afterward from the
                          invoice page.
                        </p>
                        {billingMode === "instalment" && (
                          <div className="space-y-3 rounded-md border p-3">
                            <span className="text-sm font-medium">Instalment plan</span>
                            <div className="grid grid-cols-3 gap-3">
                              <Field label="Number of instalments" htmlFor="assign-instalment-count">
                                <Input
                                  id="assign-instalment-count"
                                  type="number"
                                  min={2}
                                  step={1}
                                  value={instalmentCount}
                                  onChange={(e) => {
                                    setInstalmentCount(e.target.value);
                                    setScheduleManuallyEdited(false);
                                  }}
                                  placeholder="e.g. 9"
                                />
                              </Field>
                              <Field label="Agreement start date" htmlFor="assign-instalment-start">
                                <Input
                                  id="assign-instalment-start"
                                  type="date"
                                  value={instalmentStartDate}
                                  onChange={(e) => {
                                    setInstalmentStartDate(e.target.value);
                                    setScheduleManuallyEdited(false);
                                  }}
                                />
                              </Field>
                              <Field label="First instalment amount (SAR)" htmlFor="assign-instalment-first">
                                <Input
                                  id="assign-instalment-first"
                                  type="number"
                                  min={0}
                                  max={total}
                                  step="0.01"
                                  value={depositAmount}
                                  onChange={(e) => {
                                    setDepositAmount(e.target.value);
                                    setScheduleManuallyEdited(false);
                                  }}
                                  placeholder={`0 – ${formatSAR(total)}`}
                                />
                              </Field>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              The remaining {formatSAR(Math.max(0, total - (Number(depositAmount) || 0)))} splits
                              evenly across the rest, one calendar month apart starting from the agreement start
                              date — computed automatically into the schedule below. Edit any row directly to
                              override a specific amount or date (e.g. if an instalment isn&apos;t an even split);
                              further edits above then stop overwriting your changes until you clear a field
                              again.
                            </p>
                          </div>
                        )}
                        <InstallmentScheduleEditor
                          rows={installmentSchedule}
                          onChange={(rows) => {
                            setScheduleManuallyEdited(true);
                            setInstallmentSchedule(rows);
                          }}
                        />
                        {billingMode === "deposit" && (
                          <Field label="Deposit amount (SAR)" htmlFor="assign-deposit">
                            <Input
                              id="assign-deposit"
                              type="number"
                              min={0}
                              max={total}
                              step="0.01"
                              value={depositAmount}
                              onChange={(e) => setDepositAmount(e.target.value)}
                              placeholder={`0 – ${formatSAR(total)}`}
                            />
                            <div className="mt-2 flex gap-2">
                              {[0.25, 0.5, 0.75].map((pct) => (
                                <Button
                                  key={pct}
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setDepositAmount(String(Math.round(total * pct * 100) / 100))
                                  }
                                >
                                  {pct * 100}%
                                </Button>
                              ))}
                              <div className="w-36">
                                <SelectField
                                  value=""
                                  onChange={(v) => {
                                    const n = Number(v);
                                    if (n > 0) setDepositAmount(String(Math.round((total / n) * 100) / 100));
                                  }}
                                  placeholder="Split into…"
                                  options={[2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
                                    value: String(n),
                                    label: `${n} payments`,
                                  }))}
                                />
                              </div>
                            </div>
                            <p className="mt-2 text-xs text-muted-foreground">
                              The deposit is recorded as a partial payment against the total billed
                              amount ({formatSAR(total)}, after discount and VAT). The balance stays
                              owed and the member remains <strong>pending</strong> until paid in full.
                            </p>
                          </Field>
                        )}
                        {billingMode === "now" || billingMode === "deposit" || billingMode === "instalment" ? (
                          <>
                            <Field label="Payment method">
                              <SelectField
                                value={paymentMethod}
                                onChange={setPaymentMethod}
                                options={[
                                  { value: "cash", label: "Cash" },
                                  { value: "card", label: "Card" },
                                  { value: "bank-transfer", label: "Bank transfer" },
                                  { value: "cheque", label: "Cheque" },
                                ]}
                              />
                            </Field>
                            <Field label="Reference / Transaction ID" htmlFor="assign-payment-ref">
                              <Input
                                id="assign-payment-ref"
                                value={paymentReference}
                                onChange={(e) => setPaymentReference(e.target.value)}
                                placeholder="Transaction ID, cheque no., bank ref…"
                              />
                            </Field>
                          </>
                        ) : payLinkGatewayFor(billingMode) ? (
                          payLink ? (
                            <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                              <p className="text-xs font-medium text-foreground">
                                {payLink.provider === "tamara" ? "Tamara" : payLink.provider === "telr" ? "Card" : "Tabby"} pay-link
                              </p>
                              <div className="flex items-center gap-2">
                                <Input readOnly value={payLink.url} className="text-xs" />
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    navigator.clipboard
                                      ?.writeText(payLink.url)
                                      .then(() => toast.success("Pay-link copied"))
                                      .catch(() => toast.error("Could not copy"));
                                  }}
                                >
                                  <Copy className="h-4 w-4" />
                                </Button>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                Pay-link emailed to {subject?.email || "the customer"}.
                              </p>
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              A {GATEWAY_LABEL[payLinkGatewayFor(billingMode) ?? "telr"]} pay-link will be created
                              and emailed to {subject?.email || "the customer"}. The membership stays{" "}
                              <strong>pending</strong> until they complete payment.
                            </p>
                          )
                        ) : billingMode === "manual" ? (
                          <>
                            <Field label="BNPL provider">
                              <SelectField
                                value={bnplProvider}
                                onChange={(v) => setBnplProvider(v === "tamara" ? "tamara" : "tabby")}
                                options={[
                                  { value: "tabby", label: "Tabby" },
                                  { value: "tamara", label: "Tamara" },
                                ]}
                              />
                            </Field>
                            <Field label="Reference / Transaction ID" htmlFor="assign-bnpl-ref">
                              <Input
                                id="assign-bnpl-ref"
                                value={paymentReference}
                                onChange={(e) => setPaymentReference(e.target.value)}
                                placeholder="BNPL order / payment reference…"
                              />
                            </Field>
                            <p className="text-xs text-muted-foreground">
                              Records a payment already taken through{" "}
                              {bnplProvider === "tamara" ? "Tamara" : "Tabby"} outside the system, by reference.
                            </p>
                          </>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            An invoice will be issued. The member stays <strong>pending</strong> (no access) until it&rsquo;s paid.
                          </p>
                        )}
                      </div>
                    );
                  })()
                : null}
              </div>

              {/* Athlete details — academy plans require an athlete. When the
                  chosen contact has no linked athlete yet, capture details to
                  provision one (with an app login) and tie the membership to it. */}
              {needsAthleteDetails && (
                <div className="space-y-3 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm sm:col-span-2">
                  <div>
                    <p className="font-medium text-foreground">Athlete details</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      This academy plan needs an athlete profile. We&apos;ll create one (with an app
                      login) and tie the membership to it — all in one click.
                    </p>
                  </div>
                  {!subject?.email && (
                    <Field label="Email * (becomes the athlete's app login)" htmlFor="am-athlete-email">
                      <Input
                        id="am-athlete-email"
                        type="email"
                        value={athleteEmail}
                        onChange={(e) => setAthleteEmail(e.target.value)}
                        placeholder="name@example.com"
                      />
                    </Field>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Date of birth *" htmlFor="am-athlete-dob">
                      <Input
                        id="am-athlete-dob"
                        type="date"
                        value={athleteDob}
                        onChange={(e) => setAthleteDob(e.target.value)}
                      />
                    </Field>
                    <Field label="Jersey number *" htmlFor="am-athlete-jersey">
                      <Input
                        id="am-athlete-jersey"
                        type="number"
                        min={0}
                        value={athleteJersey}
                        onChange={(e) => setAthleteJersey(e.target.value)}
                        placeholder="e.g. 10"
                      />
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Position">
                      <SelectField
                        value={athletePosition}
                        onChange={setAthletePosition}
                        options={POSITION_OPTIONS}
                      />
                    </Field>
                    <Field label="Nationality">
                      <ComboField
                        value={athleteNationality}
                        onChange={setAthleteNationality}
                        options={NATIONALITY_OPTIONS}
                        placeholder="Select nationality…"
                      />
                    </Field>
                  </div>
                </div>
              )}

              {requiresAthlete && linkedAthleteId && (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Academy plan — this membership will be tied to the contact&apos;s existing athlete
                  profile.
                </p>
              )}
              </div>
            </div>
          )}

          {(qrIssuing || qrResult || qrError) && (
            <div className="border-t p-4">
              {qrIssuing ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  Issuing BioStar QR credential…
                </p>
              ) : qrResult ? (
                <div className="flex flex-col items-center gap-3 rounded-md border bg-muted/30 p-4 text-center">
                  <p className="text-sm font-medium text-foreground">
                    QR pass for {qrResult.memberName}
                  </p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrResult.dataUrl} alt="BioStar QR access pass" className="h-56 w-56" />
                  <p className="font-mono text-[11px] text-muted-foreground">{qrResult.cardId}</p>
                  <p className="text-xs text-muted-foreground">
                    Show this to the reader at the door — readable by any connected BioStar face/QR
                    device.
                    {qrResult.expiresAt
                      ? ` Valid until ${new Date(qrResult.expiresAt).toLocaleString()}.`
                      : ""}
                  </p>
                </div>
              ) : qrError ? (
                <p className="text-xs text-amber-600 dark:text-amber-400">{qrError}</p>
              ) : null}
            </div>
          )}

          <DialogFooter className="border-t p-4">
            {payLink ? (
              <Button type="button" onClick={() => onCreated()}>
                Done
              </Button>
            ) : qrResult || qrError ? (
              <Button type="button" onClick={() => onCreated()} disabled={qrIssuing}>
                Done
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving || loading || (needsDuplicateConfirm && !confirmDuplicate)}
                >
                  {saving ? "Saving…" : "Assign"}
                </Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
