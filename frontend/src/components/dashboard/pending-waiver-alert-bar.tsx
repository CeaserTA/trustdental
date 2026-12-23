import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, X } from "lucide-react";
import { clinicalApi, type WaiverRequestItem } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatUGX } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

export function PendingWaiverAlertBar() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [rejecting, setRejecting] = React.useState<WaiverRequestItem | null>(null);
  const [rejectNote, setRejectNote] = React.useState("");

  const waiversQuery = useQuery({
    queryKey: ["waiver-requests", "pending"],
    queryFn: () => clinicalApi.listWaiverRequests({ status: "pending" }),
    refetchInterval: 60_000,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["waiver-requests"] });
    queryClient.invalidateQueries({ queryKey: ["visits"] });
    queryClient.invalidateQueries({ queryKey: ["invoices"] });
  };

  const approveMutation = useMutation({
    mutationFn: (id: number) => clinicalApi.approveWaiverRequest(id),
    onSuccess: (res) => {
      invalidate();
      toast({
        variant: "success",
        title: "Emergency waiver approved",
        description: `${res.data.visit.patient_name ?? "Patient"} moved to waiting for doctor.`,
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not approve waiver",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, note }: { id: number; note: string }) =>
      clinicalApi.rejectWaiverRequest(id, note),
    onSuccess: () => {
      invalidate();
      toast({
        variant: "info",
        title: "Waiver request rejected",
        description: "The visit remains awaiting consultation payment.",
      });
      setRejecting(null);
      setRejectNote("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not reject waiver",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const requests = waiversQuery.data?.data ?? [];
  if (requests.length === 0) return null;

  return (
    <>
      <section
        role="region"
        aria-label="Emergency waiver requests"
        className="flex flex-col gap-sm rounded border border-status-pending-border bg-status-pending-bg px-lg py-md"
      >
        <div className="flex items-center gap-sm">
          <AlertTriangle
            className="h-4 w-4 shrink-0 text-status-pending-text"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="font-body text-body-semibold text-status-pending-text">
            {requests.length} emergency waiver request{requests.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex flex-col divide-y divide-status-pending-border/60">
          {requests.map((req) => (
            <div
              key={req.id}
              className="flex flex-col justify-between gap-sm py-sm first:pt-0 last:pb-0 sm:flex-row sm:items-center"
            >
              <div className="flex flex-col">
                <span className="font-body text-body-medium text-text-primary">
                  {req.patient_name}
                  {req.consultation_fee_amount !== null
                    ? ` · ${formatUGX(req.consultation_fee_amount)}`
                    : ""}
                </span>
                <span className="font-caption text-caption text-text-secondary">
                  &ldquo;{req.reason}&rdquo; — requested by {req.requested_by_name}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-xs">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={approveMutation.isPending}
                  onClick={() => approveMutation.mutate(req.id)}
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Approve</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setRejectNote("");
                    setRejecting(req);
                  }}
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Reject</span>
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <Modal open={Boolean(rejecting)} onOpenChange={(o) => !o && setRejecting(null)}>
        <ModalContent
          title="Reject waiver request"
          description={
            rejecting
              ? `${rejecting.patient_name} · "${rejecting.reason}" (requested by ${rejecting.requested_by_name})`
              : undefined
          }
        >
          <FormField label="Reason for rejecting" htmlFor="reject-waiver-note" required>
            <Textarea
              id="reject-waiver-note"
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="e.g. Patient can pay consultation fee at reception"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setRejecting(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={rejectNote.trim().length < 2 || rejectMutation.isPending}
              onClick={() =>
                rejecting && rejectMutation.mutate({ id: rejecting.id, note: rejectNote.trim() })
              }
            >
              {rejectMutation.isPending ? "Rejecting..." : "Reject request"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
}
