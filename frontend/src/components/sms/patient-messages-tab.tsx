import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { smsAdminApi } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDateTime } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

export interface PatientMessagesTabProps {
  patient: { id: number; full_name: string; phone: string; sms_opt_out: boolean };
  canSend: boolean;
}

export function PatientMessagesTab({ patient, canSend }: PatientMessagesTabProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [body, setBody] = React.useState("");

  const messagesQuery = useQuery({
    queryKey: ["sms", "messages", "patient", patient.id],
    queryFn: () => smsAdminApi.listMessages({ patient_id: patient.id }),
  });

  const optOutMutation = useMutation({
    mutationFn: (optOut: boolean) => smsAdminApi.togglePatientSmsOptOut(patient.id, optOut),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["patients", patient.id] });
      toast({
        variant: "info",
        title: res.data.sms_opt_out ? "SMS opted out" : "SMS opted in",
        description: res.data.sms_opt_out
          ? `${patient.full_name} will not receive automated or manual SMS.`
          : `${patient.full_name} can now receive clinic SMS reminders.`,
      });
    },
  });

  const sendMutation = useMutation({
    mutationFn: () =>
      smsAdminApi.sendMessage({
        patient_id: patient.id,
        phone: patient.phone,
        body,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sms", "messages"] });
      toast({ variant: "success", title: "SMS sent", description: `Sent to ${patient.phone}.` });
      setBody("");
    },
    onError: (err) =>
      toast({ variant: "error", title: "Could not send SMS", description: getPlainErrorMessage(err) }),
  });

  const messages = messagesQuery.data?.data ?? [];

  return (
    <div className="flex flex-col gap-xl">
      <Card>
        <CardHeader>
          <CardTitle>SMS preferences &amp; quick message</CardTitle>
          <label className="inline-flex items-center gap-sm font-body text-body-md text-text-primary">
            <input
              type="checkbox"
              checked={patient.sms_opt_out}
              onChange={(e) => optOutMutation.mutate(e.target.checked)}
              className="h-4 w-4 rounded-sm border-border text-primary"
            />
            <span>Opt out of SMS reminders</span>
          </label>
        </CardHeader>
        <CardContent className="flex flex-col gap-md">
          {canSend ? (
            <>
              <FormField label={`Send SMS to ${patient.phone}`} htmlFor="pm-body">
                <Textarea
                  id="pm-body"
                  value={body}
                  disabled={patient.sms_opt_out}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={
                    patient.sms_opt_out
                      ? "Patient has opted out of SMS."
                      : "Write an appointment or follow-up message..."
                  }
                />
              </FormField>
              <div className="flex justify-end">
                <Button
                  variant="primary"
                  disabled={patient.sms_opt_out || !body.trim() || sendMutation.isPending}
                  onClick={() => sendMutation.mutate()}
                >
                  <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Send SMS</span>
                </Button>
              </div>
            </>
          ) : (
            <p className="font-body text-body-md text-text-secondary">
              Only Admin and Receptionist roles can send SMS messages.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Message history</CardTitle>
        </CardHeader>
        <CardContent>
          {messages.length === 0 ? (
            <p className="font-body text-body-md text-text-secondary">No SMS messages sent to this patient yet.</p>
          ) : (
            <div className="divide-y divide-border">
              {messages.map((m) => (
                <div key={m.id} className="flex flex-col gap-xs py-md first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-sm">
                    <span className="font-caption text-caption tabular-nums text-text-secondary">
                      {formatDateTime(m.sent_at)} · {m.created_by_name}
                    </span>
                    <Badge variant={m.status === "delivered" ? "paid" : m.status === "failed" ? "overdue" : "scheduled"}>
                      {m.status}
                    </Badge>
                  </div>
                  <p className="font-body text-body-md text-text-primary">{m.body}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
