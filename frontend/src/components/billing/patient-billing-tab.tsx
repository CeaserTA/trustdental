import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Shield } from "lucide-react";
import { billingApi, type Invoice } from "@/api";
import { formatDate, formatUGX } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type TableColumn } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { CreateInvoiceModal } from "@/components/billing/create-invoice-modal";
import { invoiceBadgeVariant, invoiceStatusLabel } from "@/pages/invoice-detail-page";

export interface PatientBillingTabProps {
  patient: { id: number; full_name: string; patient_number: string };
  canCreateInvoice: boolean;
}

export function PatientBillingTab({ patient, canCreateInvoice }: PatientBillingTabProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [createInvOpen, setCreateInvOpen] = React.useState(false);
  const [addInsOpen, setAddInsOpen] = React.useState(false);
  const [providerId, setProviderId] = React.useState("");
  const [memberNumber, setMemberNumber] = React.useState("");
  const [coverageNotes, setCoverageNotes] = React.useState("");

  const invoicesQuery = useQuery({
    queryKey: ["invoices", "patient", patient.id],
    queryFn: () => billingApi.listInvoices({ patient_id: patient.id, per_page: 50 }),
  });

  const insurancesQuery = useQuery({
    queryKey: ["patient-insurances", patient.id],
    queryFn: () => billingApi.listPatientInsurances(patient.id),
  });

  const providersQuery = useQuery({
    queryKey: ["insurance-providers"],
    queryFn: () => billingApi.listInsuranceProviders(),
    enabled: addInsOpen,
  });

  const addInsMutation = useMutation({
    mutationFn: () =>
      billingApi.addPatientInsurance(patient.id, {
        insurance_provider_id: Number(providerId),
        member_number: memberNumber,
        coverage_notes: coverageNotes || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patient-insurances", patient.id] });
      toast({ variant: "success", title: "Insurance policy linked to patient" });
      setAddInsOpen(false);
      setProviderId("");
      setMemberNumber("");
      setCoverageNotes("");
    },
  });

  const columns: TableColumn<Invoice>[] = [
    {
      key: "invoice_number",
      header: "Invoice No.",
      render: (row) => (
        <Link
          to={`/billing/invoices/${row.id}`}
          className="font-body text-body-medium tabular-nums text-primary hover:underline"
        >
          {row.invoice_number}
        </Link>
      ),
    },
    {
      key: "issued_at",
      header: "Issued",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {formatDate(row.issued_at)}
        </span>
      ),
    },
    {
      key: "total",
      header: "Patient total",
      align: "right",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-primary">
          {formatUGX(row.total)}
        </span>
      ),
    },
    {
      key: "balance",
      header: "Balance due",
      align: "right",
      render: (row) => (
        <span
          className={
            row.balance > 0
              ? "font-body text-body-medium tabular-nums text-status-overdue-text"
              : "font-body text-body-md tabular-nums text-text-secondary"
          }
        >
          {formatUGX(row.balance)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge variant={invoiceBadgeVariant(row.status)}>
          {invoiceStatusLabel(row.status)}
        </Badge>
      ),
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      render: (row) => (
        <Button variant="secondary" size="sm" asChild>
          <Link to={`/billing/invoices/${row.id}`}>View</Link>
        </Button>
      ),
    },
  ];

  const insurances = insurancesQuery.data?.data ?? [];

  return (
    <div className="flex flex-col gap-xl">
      {/* Patient insurance policies */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-sm">
            <Shield className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
            <CardTitle>Insurance coverage</CardTitle>
          </div>
          {canCreateInvoice ? (
            <Button variant="secondary" size="sm" onClick={() => setAddInsOpen(true)}>
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Add insurance</span>
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {insurances.length === 0 ? (
            <p className="font-body text-body-md text-text-secondary">
              No active insurance policy recorded (self-pay patient).
            </p>
          ) : (
            <div className="divide-y divide-border">
              {insurances.map((ins) => (
                <div key={ins.id} className="flex flex-wrap items-center justify-between gap-sm py-sm first:pt-0 last:pb-0">
                  <div className="flex flex-col">
                    <span className="font-body text-body-medium text-text-primary">
                      {ins.provider_name}
                    </span>
                    <span className="font-caption text-caption text-text-secondary">
                      Member No.: <span className="tabular-nums">{ins.member_number}</span>
                      {ins.coverage_notes ? ` · ${ins.coverage_notes}` : ""}
                    </span>
                  </div>
                  <Badge variant="paid">Active</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Invoices list */}
      <div className="flex flex-col gap-md">
        <div className="flex items-center justify-between">
          <h3 className="font-title text-section-title text-text-primary">Patient invoices</h3>
          {canCreateInvoice ? (
            <Button variant="primary" onClick={() => setCreateInvOpen(true)}>
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Create invoice</span>
            </Button>
          ) : null}
        </div>
        <DataTable
          columns={columns}
          data={invoicesQuery.data?.data ?? []}
          rowKey={(r) => r.id}
          dense
          emptyTitle="No invoices for this patient"
          emptyDescription="Create an invoice from completed treatment plan items or clinic services."
        />
      </div>

      <CreateInvoiceModal
        open={createInvOpen}
        onOpenChange={setCreateInvOpen}
        lockedPatient={patient}
        onCreated={(inv) => navigate(`/billing/invoices/${inv.id}`)}
      />

      <Modal open={addInsOpen} onOpenChange={setAddInsOpen}>
        <ModalContent title="Add patient insurance" description={`Link an insurance policy to ${patient.full_name}.`}>
          <div className="flex flex-col gap-md">
            <FormField label="Insurance provider" htmlFor="pi-prov" required>
              <Select value={providerId} onValueChange={setProviderId}>
                <SelectTrigger id="pi-prov">
                  <SelectValue placeholder="Select provider" />
                </SelectTrigger>
                <SelectContent>
                  {(providersQuery.data?.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Member number" htmlFor="pi-mem" required>
              <Input id="pi-mem" value={memberNumber} onChange={(e) => setMemberNumber(e.target.value)} placeholder="e.g. AAR-UG-448210" />
            </FormField>
            <FormField label="Coverage notes" htmlFor="pi-notes">
              <Input id="pi-notes" value={coverageNotes} onChange={(e) => setCoverageNotes(e.target.value)} placeholder="e.g. 50% covered on restorative care" />
            </FormField>
          </div>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setAddInsOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!providerId || !memberNumber.trim()} onClick={() => addInsMutation.mutate()}>Save insurance</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
