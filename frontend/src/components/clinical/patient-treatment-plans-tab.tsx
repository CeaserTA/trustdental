import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, ClipboardList, Lock, Plus, X } from "lucide-react";
import { clinicalApi, type TreatmentPlan, type TreatmentPlanItem, type TreatmentPlanStatus } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDate, formatUGX } from "@/lib/formatters";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

function planBadgeVariant(status: TreatmentPlanStatus): BadgeProps["variant"] {
  if (status === "completed") return "paid";
  if (status === "in_progress" || status === "accepted") return "pending";
  if (status === "cancelled") return "overdue";
  return "scheduled";
}

export interface PatientTreatmentPlansTabProps {
  patientId: number;
  canEdit: boolean;
  canViewBilling: boolean;
}

export function PatientTreatmentPlansTab({ patientId, canEdit, canViewBilling }: PatientTreatmentPlansTabProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isAdmin = user?.role === "admin";

  const [newPlanOpen, setNewPlanOpen] = React.useState(false);
  const [planTitle, setPlanTitle] = React.useState("");
  const [planNotes, setPlanNotes] = React.useState("");
  const [addingToPlan, setAddingToPlan] = React.useState<TreatmentPlan | null>(null);
  const [historicalItem, setHistoricalItem] = React.useState<TreatmentPlanItem | null>(null);
  const [historicalReason, setHistoricalReason] = React.useState("");

  // Add item form state
  const [selectedServiceId, setSelectedServiceId] = React.useState<string>("");
  const [itemDescription, setItemDescription] = React.useState("");
  const [itemTooth, setItemTooth] = React.useState("");
  const [itemQty, setItemQty] = React.useState(1);
  const [itemPrice, setItemPrice] = React.useState(0);

  const plansQuery = useQuery({
    queryKey: ["clinical", "plans", patientId],
    queryFn: () => clinicalApi.listTreatmentPlans(patientId),
  });

  const servicesQuery = useQuery({
    queryKey: ["services"],
    queryFn: () => clinicalApi.listServices(),
  });

  const visitsQuery = useQuery({
    queryKey: ["clinical", "visits", patientId],
    queryFn: () => clinicalApi.listVisits(patientId),
  });

  const createPlanMutation = useMutation({
    mutationFn: () =>
      clinicalApi.createTreatmentPlan(patientId, {
        title: planTitle,
        notes: planNotes || null,
        items: [],
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clinical", "plans", patientId] });
      toast({ variant: "success", title: "Treatment plan created" });
      setPlanTitle("");
      setPlanNotes("");
      setNewPlanOpen(false);
    },
    onError: (err) => toast({ variant: "error", title: "Error", description: getPlainErrorMessage(err) }),
  });

  const acceptPlanMutation = useMutation({
    mutationFn: (planId: number) => clinicalApi.updateTreatmentPlanStatus(planId, "accepted"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clinical", "plans", patientId] });
      toast({ variant: "success", title: "Treatment plan accepted" });
    },
  });

  const addItemMutation = useMutation({
    mutationFn: () =>
      clinicalApi.addTreatmentPlanItem(addingToPlan!.id, {
        service_id: selectedServiceId ? Number(selectedServiceId) : null,
        tooth_number: itemTooth || null,
        description: itemDescription,
        quantity: itemQty,
        ...(canViewBilling ? { unit_price: itemPrice } : {}),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clinical", "plans", patientId] });
      toast({ variant: "success", title: "Procedure added to treatment plan" });
      setAddingToPlan(null);
      setSelectedServiceId("");
      setItemDescription("");
      setItemTooth("");
      setItemQty(1);
      setItemPrice(0);
    },
    onError: (err) => toast({ variant: "error", title: "Error", description: getPlainErrorMessage(err) }),
  });

  const activeWithDoctorVisit = React.useMemo(() => {
    const visits = visitsQuery.data?.data ?? [];
    return (
      visits.find(
        (v) =>
          v.status === "with_doctor" &&
          (isAdmin || (user?.role === "dentist" && v.dentist_id === user.id))
      ) ?? null
    );
  }, [visitsQuery.data, isAdmin, user]);

  const completeItemMutation = useMutation({
    mutationFn: ({ itemId, historicalReasonText }: { itemId: number; historicalReasonText?: string }) =>
      clinicalApi.completeTreatmentPlanItem(
        itemId,
        activeWithDoctorVisit?.id ?? null,
        historicalReasonText
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clinical", "plans", patientId] });
      toast({
        variant: "success",
        title: "Plan item marked completed",
        description: activeWithDoctorVisit
          ? "Attached to the active visit and flagged as ready for billing."
          : "Recorded as historical work and flagged as ready for billing.",
      });
      setHistoricalItem(null);
      setHistoricalReason("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not complete procedure",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const cancelItemMutation = useMutation({
    mutationFn: (itemId: number) => clinicalApi.cancelTreatmentPlanItem(itemId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clinical", "plans", patientId] });
      toast({ variant: "info", title: "Plan item cancelled" });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not cancel procedure",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const plans = plansQuery.data?.data ?? [];
  const services = (servicesQuery.data?.data ?? []).filter((s) => s.is_active);

  const handleSelectService = (serviceId: string) => {
    setSelectedServiceId(serviceId);
    const svc = services.find((s) => String(s.id) === serviceId);
    if (svc) {
      setItemDescription(svc.name);
      if (canViewBilling) setItemPrice(svc.default_price ?? 0);
    }
  };

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div className="flex flex-col gap-xs">
          <h3 className="font-title text-section-title text-text-primary">Treatment plans</h3>
          {!canEdit ? (
            <p className="inline-flex items-center gap-xs font-caption text-caption text-text-secondary">
              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Read-only view for Receptionist.</span>
            </p>
          ) : !activeWithDoctorVisit ? (
            <p className="font-caption text-caption text-text-secondary">
              {isAdmin
                ? "No active visit in progress. Start the visit first, or record historical completion with a reason."
                : "Start the patient's visit from your queue before marking planned procedures completed."}
            </p>
          ) : null}
        </div>
        {canEdit ? (
          <Button variant="primary" onClick={() => setNewPlanOpen(true)}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>New treatment plan</span>
          </Button>
        ) : null}
      </div>

      {plans.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-5 w-5" strokeWidth={1.75} />}
          title="No treatment plans yet"
          description="Create a treatment plan from the clinic service list to track planned procedures and make completed items billable."
          action={
            canEdit ? (
              <Button variant="primary" onClick={() => setNewPlanOpen(true)}>
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>New treatment plan</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-lg">
          {plans.map((plan) => {
            const activeItems = plan.items.filter((i) => i.status !== "cancelled");
            const completedCount = activeItems.filter((i) => i.status === "completed").length;
            const totalEstimate = activeItems.reduce(
              (sum, i) => sum + i.quantity * (i.unit_price ?? 0),
              0
            );

            return (
              <Card key={plan.id}>
                <CardHeader className="flex-wrap gap-md">
                  <div className="flex flex-col gap-xs">
                    <div className="flex flex-wrap items-center gap-sm">
                      <CardTitle>{plan.title}</CardTitle>
                      <Badge variant={planBadgeVariant(plan.status)}>
                        {plan.status.replace("_", " ")}
                      </Badge>
                    </div>
                    <span className="font-caption text-caption tabular-nums text-text-secondary">
                      Created {formatDate(plan.created_at)} by {plan.dentist_name} ·{" "}
                      {completedCount} of {activeItems.length} items completed
                      {canViewBilling ? ` · Est. ${formatUGX(totalEstimate)}` : null}
                    </span>
                  </div>

                  {canEdit ? (
                    <div className="flex flex-wrap items-center gap-xs">
                      {plan.status === "proposed" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => acceptPlanMutation.mutate(plan.id)}
                        >
                          <Check className="h-3.5 w-3.5 text-status-paid-text" strokeWidth={1.75} aria-hidden="true" />
                          <span>Accept plan</span>
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setAddingToPlan(plan)}
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Add procedure</span>
                      </Button>
                    </div>
                  ) : null}
                </CardHeader>

                <CardContent className="flex flex-col gap-md">
                  {plan.notes ? (
                    <p className="font-body text-body-md text-text-secondary">{plan.notes}</p>
                  ) : null}

                  {plan.items.length === 0 ? (
                    <p className="font-body text-body-md text-text-muted">
                      No procedures added to this plan yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded border border-border">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="border-b border-border bg-surface-subtle">
                            <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">
                              Procedure
                            </th>
                            <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">
                              Tooth
                            </th>
                            <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                              Qty
                            </th>
                            {canViewBilling ? (
                              <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                                Total
                              </th>
                            ) : null}
                            <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">
                              Status
                            </th>
                            {canEdit ? (
                              <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                                Action
                              </th>
                            ) : null}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {plan.items.map((item) => (
                            <tr key={item.id}>
                              <td className="px-md py-sm font-body text-body-medium text-text-primary">
                                {item.description}
                              </td>
                              <td className="px-md py-sm font-body text-body-md tabular-nums text-text-secondary">
                                {item.tooth_number || "—"}
                              </td>
                              <td className="px-md py-sm text-right font-body text-body-md tabular-nums text-text-primary">
                                {item.quantity}
                              </td>
                              {canViewBilling ? (
                                <td className="px-md py-sm text-right font-body text-body-medium tabular-nums text-text-primary">
                                  {formatUGX(item.quantity * (item.unit_price ?? 0))}
                                </td>
                              ) : null}
                              <td className="px-md py-sm">
                                <div className="flex flex-wrap items-center gap-xs">
                                  <Badge
                                    variant={
                                      item.status === "completed"
                                        ? "paid"
                                        : item.status === "cancelled"
                                          ? "overdue"
                                          : "scheduled"
                                    }
                                  >
                                    {item.status}
                                  </Badge>
                                  {canViewBilling && item.status === "completed" ? (
                                    <Badge variant={item.billed_invoice_id ? "neutral" : "pending"}>
                                      {item.billed_invoice_id ? "Billed" : "Ready to bill"}
                                    </Badge>
                                  ) : null}
                                </div>
                              </td>
                              {canEdit ? (
                                <td className="px-md py-sm text-right whitespace-nowrap">
                                  {item.status === "planned" ? (
                                    <div className="inline-flex items-center gap-xs">
                                      <Button
                                        variant="primary"
                                        size="sm"
                                        disabled={completeItemMutation.isPending}
                                        onClick={() => {
                                          if (!activeWithDoctorVisit && isAdmin) {
                                            setHistoricalReason("");
                                            setHistoricalItem(item);
                                            return;
                                          }
                                          completeItemMutation.mutate({ itemId: item.id });
                                        }}
                                      >
                                        <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                        <span>Complete</span>
                                      </Button>
                                      <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => cancelItemMutation.mutate(item.id)}
                                      >
                                        <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                        <span>Cancel</span>
                                      </Button>
                                    </div>
                                  ) : (
                                    <span className="font-caption text-caption text-text-muted">—</span>
                                  )}
                                </td>
                              ) : null}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* New Treatment Plan Modal */}
      <Modal open={newPlanOpen} onOpenChange={setNewPlanOpen}>
        <ModalContent
          title="New treatment plan"
          description="Give the treatment plan a clear clinical title; add procedures next."
        >
          <div className="flex flex-col gap-md">
            <FormField label="Plan title" htmlFor="tp-title" required>
              <Input
                id="tp-title"
                value={planTitle}
                onChange={(e) => setPlanTitle(e.target.value)}
                placeholder="e.g. Lower molar root canal & crown restoration"
              />
            </FormField>
            <FormField label="Clinical notes" htmlFor="tp-notes">
              <Textarea
                id="tp-notes"
                value={planNotes}
                onChange={(e) => setPlanNotes(e.target.value)}
                placeholder="Optional treatment sequence or clinical precautions"
              />
            </FormField>
          </div>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setNewPlanOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!planTitle.trim() || createPlanMutation.isPending}
              onClick={() => createPlanMutation.mutate()}
            >
              Create plan
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Add Procedure Modal */}
      <Modal open={Boolean(addingToPlan)} onOpenChange={(o) => !o && setAddingToPlan(null)}>
        <ModalContent
          title="Add procedure to plan"
          description={addingToPlan?.title}
        >
          <div className="flex flex-col gap-md">
            <FormField label="Select clinic service" htmlFor="tpi-svc">
              <Select value={selectedServiceId} onValueChange={handleSelectService}>
                <SelectTrigger id="tpi-svc">
                  <SelectValue placeholder="Choose a service (optional)" />
                </SelectTrigger>
                <SelectContent>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>
                      {s.name}{canViewBilling ? ` — ${formatUGX(s.default_price ?? 0)}` : null}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="Procedure description" htmlFor="tpi-desc" required>
              <Input
                id="tpi-desc"
                value={itemDescription}
                onChange={(e) => setItemDescription(e.target.value)}
                placeholder="e.g. Composite filling"
              />
            </FormField>

            <div className={canViewBilling ? "grid gap-md sm:grid-cols-3" : "grid gap-md sm:grid-cols-2"}>
              <FormField label="Tooth No." htmlFor="tpi-tooth">
                <Input
                  id="tpi-tooth"
                  value={itemTooth}
                  onChange={(e) => setItemTooth(e.target.value)}
                  placeholder="e.g. 36"
                />
              </FormField>

              <FormField label="Qty" htmlFor="tpi-qty" required>
                <Input
                  id="tpi-qty"
                  type="number"
                  min={1}
                  value={itemQty}
                  onChange={(e) => setItemQty(Math.max(1, Number(e.target.value) || 1))}
                />
              </FormField>

              {canViewBilling ? (
                <FormField label="Unit price" htmlFor="tpi-price" required>
                  <MoneyInput id="tpi-price" value={itemPrice} onChange={setItemPrice} />
                </FormField>
              ) : null}
            </div>
          </div>

          <ModalFooter>
            <Button variant="secondary" onClick={() => setAddingToPlan(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!itemDescription.trim() || addItemMutation.isPending}
              onClick={() => addItemMutation.mutate()}
            >
              Add procedure
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Admin Historical Completion Modal */}
      <Modal
        open={Boolean(historicalItem)}
        onOpenChange={(open) => {
          if (!open) setHistoricalItem(null);
        }}
      >
        <ModalContent
          title="Record historical completion"
          description={
            historicalItem
              ? `No visit is currently with a doctor. As Admin, you can mark "${historicalItem.description}" completed by providing a reason for the audit log.`
              : undefined
          }
        >
          <FormField label="Reason for historical completion" htmlFor="tpi-hist-reason" required>
            <Textarea
              id="tpi-hist-reason"
              value={historicalReason}
              onChange={(e) => setHistoricalReason(e.target.value)}
              placeholder="e.g. Procedure completed prior to digital check-in"
            />
          </FormField>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setHistoricalItem(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={historicalReason.trim().length < 3 || completeItemMutation.isPending}
              onClick={() =>
                historicalItem &&
                completeItemMutation.mutate({
                  itemId: historicalItem.id,
                  historicalReasonText: historicalReason.trim(),
                })
              }
            >
              {completeItemMutation.isPending ? "Saving..." : "Mark completed"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
