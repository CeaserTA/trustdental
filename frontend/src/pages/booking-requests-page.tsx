import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  bookingRequestsApi, bookingStatusLabels, bookingStatuses, declineReasons,
  type BookingAction, type BookingDetail, type BookingRequest, type BookingStatus,
} from "@/api/booking-requests";
import { appointmentsApi } from "@/api/appointments";
import { patientsApi } from "@/api/patients";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable, type TableColumn } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/auth-context";
import { combineDateAndTime, addMinutesToIso } from "@/lib/appointment-utils";
import { isSlotInPast } from "@/lib/clinic-clock";
import { formatDateTime, getClinicTodayIso } from "@/lib/formatters";
import { can } from "@/lib/permissions";
import { useToast } from "@/components/ui/toast";

const statusVariants = {
  new: "scheduled", confirmed: "paid", alternative_proposed: "pending",
  declined: "overdue", spam: "neutral", expired: "neutral",
} as const;
const chooser = "h-10 w-full rounded border border-border bg-surface px-md text-body-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const label = "flex min-w-0 flex-col gap-xs font-label text-label-lg";

function Status({ status, table = false }: { status: BookingStatus; table?: boolean }) {
  return <Badge variant={statusVariants[status]} className={table ? "whitespace-normal" : undefined}>{bookingStatusLabels[status]}</Badge>;
}

function BookingActionForm({ item, mode, close }: {
  item: BookingDetail; mode: BookingAction["kind"]; close: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const schedule = mode === "confirm" || mode === "propose";
  const preferred = addMinutesToIso(item.proposed_starts_at ?? item.preferred_starts_at, 0);
  const [dentist, setDentist] = useState(String(item.proposed_dentist_id ?? item.preferred_dentist_id ?? ""));
  const [date, setDate] = useState(preferred.slice(0, 10));
  const [time, setTime] = useState(preferred.slice(11, 16));
  const requestedTimeInPast = schedule && isSlotInPast(date, time, 15);
  const [patient, setPatient] = useState("");
  const [patientSearch, setPatientSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [name, setName] = useState(() => {
    const [first, ...rest] = item.full_name.trim().split(/\s+/);
    return { first_name: first, last_name: rest.join(" "), date_of_birth: "", gender: "" };
  });
  const dentists = useQuery({ queryKey: ["appointments", "dentists"], queryFn: appointmentsApi.dentists, enabled: schedule });
  const search = useQuery({
    queryKey: ["patients", "booking-link", patientSearch],
    queryFn: () => patientsApi.list({ search: patientSearch, per_page: 10 }),
    enabled: mode === "confirm" && !creating && patientSearch.trim().length >= 2,
  });
  const choices = new Map([...item.possible_patients, ...(search.data?.data ?? [])].map(row => [row.id, row]));
  const [selectedPatientName, setSelectedPatientName] = useState("");
  const mutation = useMutation({
    mutationFn: (action: BookingAction) => bookingRequestsApi.act(item.id, action),
    onSuccess: async ({ data }) => {
      queryClient.setQueryData(["booking-requests", "detail", item.id], { data });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["booking-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["appointments"] }),
        queryClient.invalidateQueries({ queryKey: ["patients"] }),
      ]);
      toast({ title: `${data.reference} · ${bookingStatusLabels[data.status]}`, variant: "success" });
      close();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "spam") return mutation.mutate({ kind: mode });
    if (mode === "decline") return mutation.mutate({ kind: mode, data: { reason, note } });
    const appointment = { dentist_id: Number(dentist), starts_at: combineDateAndTime(date, time) };
    if (mode === "propose") return mutation.mutate({ kind: mode, data: { ...appointment, message: note } });
    const { gender, ...remaining } = name;
    if (creating && (gender === "male" || gender === "female" || gender === "other")) {
      return mutation.mutate({ kind: "confirm", data: { ...appointment, new_patient: { ...remaining, gender } } });
    }
    if (!creating && patient) mutation.mutate({ kind: "confirm", data: { ...appointment, patient_id: Number(patient) } });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-md border-t border-border pt-md">
      {schedule && (
        <>
          <label className={label}>Dentist
            <select className={chooser} value={dentist} onChange={event => setDentist(event.target.value)} required>
              <option value="">Choose dentist</option>
              {dentists.data?.data.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
      {dentists.isError && <p role="alert">Could not load dentists. <Button type="button" variant="secondary" onClick={() => void dentists.refetch()}>Retry</Button></p>}
          <div className="grid gap-md sm:grid-cols-2">
            <label className={label}>Date<Input type="date" min={getClinicTodayIso()} required value={date} onChange={event => setDate(event.target.value)} /></label>
            <label className={label}>Time (EAT)<Input type="time" required value={time} onChange={event => setTime(event.target.value)} /></label>
          </div>
          {requestedTimeInPast && (
            <p role="alert" className="rounded border border-status-pending-border bg-status-pending-bg px-md py-sm text-body-md text-status-pending-text">
              The requested time has already passed. Please choose a new date and time.
            </p>
          )}
        </>
      )}
      {mode === "confirm" && (
        <>
          <label className="flex items-center gap-sm text-body-md">
            <input type="checkbox" checked={creating} onChange={event => setCreating(event.target.checked)} /> Create a new patient
          </label>
          {creating ? (
            <>
              <label className={label}>First name<Input required minLength={2} value={name.first_name} onChange={event => setName({ ...name, first_name: event.target.value })} /></label>
              <label className={label}>Surname<Input required minLength={2} value={name.last_name} onChange={event => setName({ ...name, last_name: event.target.value })} /></label>
              <label className={label}>Date of birth<Input required type="date" max={getClinicTodayIso()} value={name.date_of_birth} onChange={event => setName({ ...name, date_of_birth: event.target.value })} /></label>
              <label className={label}>Gender
                <select className={chooser} value={name.gender} required onChange={event => setName({ ...name, gender: event.target.value })}>
                  <option value="">Select gender</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
                </select>
              </label>
              <p className="text-caption text-text-secondary">Contact details come from this request.</p>
            </>
          ) : (
            <>
              <label className={label}>Find an existing patient<Input value={patientSearch} onChange={event => setPatientSearch(event.target.value)} /></label>
              {search.isFetching && <p role="status">Searching patients…</p>}
              {search.isError && <p role="alert">Could not search patients. <Button type="button" variant="secondary" onClick={() => void search.refetch()}>Retry</Button></p>}
              <label className={label}>Patient record
                <select className={chooser} required value={patient} onChange={event => {
                  setPatient(event.target.value);
                  setSelectedPatientName(event.target.selectedOptions[0]?.text ?? "");
                }}>
                  <option value="">Link an existing patient</option>
                  {patient && !choices.has(Number(patient)) && <option value={patient}>{selectedPatientName}</option>}
                  {[...choices.values()].map(row => <option key={row.id} value={row.id}>{row.full_name} · {row.patient_number}</option>)}
                </select>
              </label>
            </>
          )}
        </>
      )}
      {mode === "decline" && (
        <label className={label}>Decline reason
          <select className={chooser} value={reason} onChange={event => setReason(event.target.value)} required>
            <option value="">Choose a reason</option>{declineReasons.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      )}
      {(mode === "propose" || mode === "decline") && (
        <label className={label}>{mode === "propose" ? "Message for the patient" : "Staff note (optional)"}
          <Textarea value={note} maxLength={500} required={mode === "propose"} onChange={event => setNote(event.target.value)} />
        </label>
      )}
      {mode === "spam" && <p className="text-body-md">Mark {item.reference} as spam?</p>}
      {mutation.error && <p role="alert" className="text-body-md text-alert-danger-text">{mutation.error.message}</p>}
      <div className="flex flex-wrap gap-sm">
        <Button type="submit" disabled={mutation.isPending || requestedTimeInPast} variant={mode === "spam" || mode === "decline" ? "destructive" : "primary"}>
          {mutation.isPending ? "Saving…" : { confirm: "Confirm appointment", propose: "Save proposed time", decline: "Decline request", spam: "Mark as spam" }[mode]}
        </Button>
        <Button type="button" variant="secondary" onClick={close} disabled={mutation.isPending}>Cancel</Button>
      </div>
    </form>
  );
}

function RequestDetail({ item, managing, close }: { item: BookingDetail; managing: boolean; close: () => void }) {
  const [action, setAction] = useState<BookingAction["kind"]>();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const actionable = managing && (item.status === "new" || item.status === "alternative_proposed");
  const fields = [
    ["Full name", item.full_name], ["Phone", item.phone], ["Email", item.email],
    ["Service", item.service_name], ["Preferred dentist", item.preferred_dentist_name || "Any dentist"],
    ["Preferred time", formatDateTime(item.preferred_starts_at)],
    ["Previous visit", item.is_returning_patient && { yes: "Yes", no: "No", unsure: "Not sure" }[item.is_returning_patient]],
    ["Insurance", item.insurance_provider_name || item.insurance_other], ["Reason", item.reason],
    ["Consent", `Version ${item.consent_text_version} · ${formatDateTime(item.consent_given_at)}`],
    ["Proposed time", item.proposed_starts_at ? formatDateTime(item.proposed_starts_at) : null],
    ["Decline reason", item.decline_reason], ["Staff note", item.staff_note],
  ];
  return (
    <Card className="flex min-w-0 flex-col gap-md p-lg" aria-label="Booking request details">
      <div className="flex items-start justify-between gap-sm">
        <div><h2 ref={heading} tabIndex={-1} className="font-title text-section-title tabular-nums">{item.reference}</h2><Status status={item.status} /></div>
        <Button variant="secondary" size="sm" onClick={close}>Close details</Button>
      </div>
      <dl className="grid grid-cols-2 gap-md text-body-md">
        {fields.map(([name, value]) => value && (
          <div key={name} className="min-w-0"><dt className="text-caption text-text-secondary">{name}</dt><dd className="break-words whitespace-pre-line">{value}</dd></div>
        ))}
      </dl>
      <section className="rounded border border-border p-md">
        <h3 className="font-title text-card-title">Possible existing patients</h3>
        {item.possible_patients.length ? <ul className="mt-sm space-y-sm">
          {item.possible_patients.map(patient => <li key={patient.id}>
            <Link className="text-primary underline" to={`/patients/${patient.id}`}>{patient.full_name}</Link>
            <div className="text-caption text-text-secondary">{patient.patient_number} · {patient.phone}</div>
          </li>)}
        </ul> : <p className="mt-xs text-body-md text-text-secondary">No patient matches this phone number.</p>}
      </section>
      {item.appointment_id && <Link className="text-primary underline" to={`/appointments?date=${addMinutesToIso(item.confirmed_starts_at ?? item.preferred_starts_at, 0).slice(0, 10)}`}>Open appointments</Link>}
      {actionable && action && <BookingActionForm key={action} item={item} mode={action} close={() => setAction(undefined)} />}
      {actionable && !action && (
        <div className="grid grid-cols-2 gap-sm">
          <Button onClick={() => setAction("confirm")}>Confirm</Button>
          <Button variant="secondary" onClick={() => setAction("propose")}>Propose another time</Button>
          <Button variant="secondary" onClick={() => setAction("decline")}>Decline</Button>
          <Button variant="secondary" onClick={() => setAction("spam")}>Mark as spam</Button>
        </div>
      )}
    </Card>
  );
}

export function BookingRequestsPage() {
  const { user } = useAuth();
  const [status, setStatus] = useState<BookingStatus>();
  const [date, setDate] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number>();
  const reviewButton = useRef<HTMLButtonElement | null>(null);
  const filters = { status, search: search.trim(), date, page };
  const list = useQuery({ queryKey: ["booking-requests", "list", filters], queryFn: () => bookingRequestsApi.list(filters) });
  const detail = useQuery({
    queryKey: ["booking-requests", "detail", selected], queryFn: () => bookingRequestsApi.detail(selected!), enabled: !!selected,
  });
  const columns: TableColumn<BookingRequest>[] = [
    { key: "reference", header: "Reference", className: "whitespace-nowrap tabular-nums", render: row => row.reference },
    { key: "name", header: "Patient", render: row => row.full_name },
    { key: "service", header: "Service", render: row => row.service_name },
    { key: "preferred", header: "Preferred time", className: "whitespace-nowrap", render: row => formatDateTime(row.preferred_starts_at) },
    { key: "status", header: "Status", render: row => <Status status={row.status} table /> },
    { key: "review", header: "Action", render: row => <Button size="sm" variant="secondary" aria-label={`Review ${row.reference}`}
      onClick={event => { reviewButton.current = event.currentTarget; setSelected(row.id); }}>Review</Button> },
  ];
  const narrowColumns = selected ? columns.map(column => ({ ...column, className: `!px-sm ${column.className ?? ""}` })) : columns;
  return (
    <>
      <PageHeader title="Booking requests" description="Review appointment requests sent through the public website." />
      <div className="flex flex-wrap gap-sm" aria-label="Request status filters" role="group">
        {([undefined, ...bookingStatuses] as const).map(value => (
          <Button key={value || "all"} size="sm" variant={status === value ? "primary" : "secondary"}
            aria-pressed={status === value} className={status === value ? "!text-on-primary" : undefined}
            onClick={() => { setStatus(value); setPage(1); }}>
            {value ? bookingStatusLabels[value] : "All"} {list.data?.counts[value ?? "all"] ?? ""}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-md">
        <label className={label}>Search requests<Input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <label className={label}>Preferred date<Input type="date" value={date} onChange={event => { setDate(event.target.value); setPage(1); }} /></label>
        {(date || search) && <Button variant="secondary" onClick={() => { setDate(""); setSearch(""); setPage(1); }}>Clear filters</Button>}
      </div>
      <div className={`grid items-start gap-lg ${selected ? "xl:grid-cols-[minmax(0,1.5fr)_minmax(350px,1fr)]" : ""}`}>
        <div className="min-w-0">
          {list.isPending ? <Card className="p-lg" role="status">Loading booking requests…</Card> : list.isError ? (
            <Card className="p-lg"><p role="alert">Could not load booking requests.</p><Button variant="secondary" onClick={() => void list.refetch()}>Retry</Button></Card>
          ) : <DataTable dense columns={narrowColumns} data={list.data.data} rowKey={item => item.id}
            emptyTitle="No booking requests found"
            pagination={{ page: list.data.meta.current_page, perPage: list.data.meta.per_page, total: list.data.meta.total, onPageChange: setPage, itemLabel: "requests" }} />}
        </div>
        {selected && (detail.data ? <RequestDetail key={selected} item={detail.data.data} managing={can(user?.role, "booking_requests.manage")} close={() => {
          setSelected(undefined);
          reviewButton.current?.focus();
        }} />
          : <Card className="p-lg">{detail.isError ? <p role="alert">Could not load request details. <Button variant="secondary" onClick={() => void detail.refetch()}>Retry</Button></p> : <p role="status">Loading request details…</p>}</Card>)}
      </div>
    </>
  );
}
