"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";

import { api, type SalesInvoiceRow } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ReportShell,
  Kpi,
  SectionTitle,
  downloadCsv,
  useRangeQuery,
  formatSAR,
  formatDate,
  type RangeValue,
} from "../_shared";

interface SalesRow {
  salesUserId?: string | null;
  salesUserName: string;
  invoices: number;
  memberships: number;
  billed: number;
  collected: number;
  outstanding: number;
}

interface SalesReport {
  rows: SalesRow[];
  totals: {
    invoices: number;
    memberships: number;
    billed: number;
    collected: number;
    outstanding: number;
  };
}

export default function SalesReportPage() {
  const [range, setRange] = useState<RangeValue>("90d");
  // Custom From/To (plain dates) override the preset buttons; picking a preset clears them.
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const presetParams = useRangeQuery(range);
  const custom = Boolean(fromDate || toDate);
  const params: Record<string, string> = custom
    ? { ...(fromDate ? { from: fromDate } : {}), ...(toDate ? { to: toDate } : {}) }
    : presetParams;
  const rangeLabel = custom ? `${fromDate || "start"}_to_${toDate || "today"}` : range;
  // Salesperson whose invoices are expanded under their row ("unassigned" = no rep).
  const [openRep, setOpenRep] = useState<string | null>(null);
  const [repInvoices, setRepInvoices] = useState<SalesInvoiceRow[] | null>(null);
  const [data, setData] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.reports
      .sales(params)
      .then((d) => !cancelled && setData(d))
      .catch(() => !cancelled && setData(null))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    setOpenRep(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, fromDate, toDate]);

  useEffect(() => {
    if (!openRep) return;
    let cancelled = false;
    api.reports
      .salesInvoices({ salesUserId: openRep, ...params })
      .then((d) => !cancelled && setRepInvoices(d.invoices))
      .catch(() => !cancelled && setRepInvoices([]));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRep, range, fromDate, toDate]);

  const repCsv = (name: string) => {
    if (!repInvoices?.length) return;
    downloadCsv(
      `sales-${name.replace(/\s+/g, "-")}-${rangeLabel}.csv`,
      repInvoices.map((i) => ({
        invoice: i.number,
        date: i.issueDate?.slice(0, 10),
        customer: i.customer,
        department: i.department || "",
        status: i.status,
        amount: i.total,
        paid: i.amountPaid,
      })),
    );
  };

  const csv = () => {
    if (!data) return;
    downloadCsv(`sales-by-rep-${rangeLabel}.csv`, [
      ...data.rows.map((r) => ({
        salesperson: r.salesUserName,
        invoices: r.invoices,
        memberships: r.memberships,
        billed: r.billed,
        collected: r.collected,
        outstanding: r.outstanding,
      })),
      {
        salesperson: "TOTAL",
        invoices: data.totals.invoices,
        memberships: data.totals.memberships,
        billed: data.totals.billed,
        collected: data.totals.collected,
        outstanding: data.totals.outstanding,
      },
    ]);
  };

  return (
    <ReportShell
      title="Sales by Salesperson"
      subtitle="Every invoice in range credited to the rep picked at assignment / invoicing."
      range={range}
      onChangeRange={(r) => {
        setFromDate("");
        setToDate("");
        setRange(r);
      }}
      onDownload={data?.rows?.length ? csv : undefined}
      actions={
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="From date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-8 w-36"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <Input
            type="date"
            aria-label="To date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => setToDate(e.target.value)}
            className="h-8 w-36"
          />
          {custom && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setFromDate("");
                setToDate("");
              }}
            >
              Clear
            </Button>
          )}
        </div>
      }
    >
      {loading || !data ? (
        <Loading />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Invoices" value={data.totals.invoices} />
            <Kpi label="Billed" value={formatSAR(data.totals.billed)} />
            <Kpi label="Collected" value={formatSAR(data.totals.collected)} hue="accent" />
            <Kpi label="Outstanding" value={formatSAR(data.totals.outstanding)} />
          </div>

          <SectionTitle>Per salesperson</SectionTitle>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Salesperson</TableHead>
                  <TableHead className="text-right">Invoices</TableHead>
                  <TableHead className="text-right">Memberships</TableHead>
                  <TableHead className="text-right">Billed</TableHead>
                  <TableHead className="text-right">Collected</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((r) => {
                  const key = r.salesUserId || "unassigned";
                  const open = openRep === key;
                  return (
                    <Fragment key={key}>
                      <TableRow
                        className="cursor-pointer hover:bg-muted/50"
                        onClick={() => {
                          setRepInvoices(null);
                          setOpenRep(open ? null : key);
                        }}
                      >
                        <TableCell className="font-medium">
                          {open ? "▾" : "▸"} {r.salesUserName}
                        </TableCell>
                        <TableCell className="text-right">{r.invoices}</TableCell>
                        <TableCell className="text-right">{r.memberships}</TableCell>
                        <TableCell className="text-right">{formatSAR(r.billed)}</TableCell>
                        <TableCell className="text-right">{formatSAR(r.collected)}</TableCell>
                        <TableCell className="text-right">{formatSAR(r.outstanding)}</TableCell>
                      </TableRow>
                      {open && (
                        <TableRow>
                          <TableCell colSpan={6} className="bg-muted/30 p-3">
                            {repInvoices === null ? (
                              <Skeleton className="h-24 w-full" />
                            ) : (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs text-muted-foreground">
                                    {repInvoices.length} invoice{repInvoices.length === 1 ? "" : "s"} for{" "}
                                    {r.salesUserName}
                                  </span>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={!repInvoices.length}
                                    onClick={() => repCsv(r.salesUserName)}
                                  >
                                    CSV
                                  </Button>
                                </div>
                                <Table>
                                  <TableHeader>
                                    <TableRow>
                                      <TableHead>Invoice #</TableHead>
                                      <TableHead>Date</TableHead>
                                      <TableHead>Customer / member</TableHead>
                                      <TableHead>Department</TableHead>
                                      <TableHead>Status</TableHead>
                                      <TableHead className="text-right">Amount</TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {repInvoices.map((i) => (
                                      <TableRow key={i.id}>
                                        <TableCell>
                                          <Link
                                            href={`/billing/invoices/${i.id}`}
                                            className="font-medium underline-offset-2 hover:underline"
                                          >
                                            {i.number}
                                          </Link>
                                        </TableCell>
                                        <TableCell>{formatDate(i.issueDate)}</TableCell>
                                        <TableCell>{i.customer || "—"}</TableCell>
                                        <TableCell>{i.department || "—"}</TableCell>
                                        <TableCell>{i.status}</TableCell>
                                        <TableCell className="text-right">{formatSAR(i.total)}</TableCell>
                                      </TableRow>
                                    ))}
                                  </TableBody>
                                </Table>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
                {data.rows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      No invoices in this range.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            &quot;Unassigned&quot; collects invoices raised without a sales person. Set the rep in
            the assign-membership dialogs or on the invoice form; it can also be changed after
            payment from the invoice edit screen.
          </p>
        </div>
      )}
    </ReportShell>
  );
}

function Loading() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
