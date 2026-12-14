import { AppointmentForm, type AppointmentFormProps } from "@/components/appointments/appointment-form";
import { Modal, ModalContent } from "@/components/ui/modal";

interface AppointmentFormModalProps extends Omit<AppointmentFormProps, "onCancel"> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AppointmentFormModal({
  open,
  onOpenChange,
  appointment,
  onSaved,
  ...props
}: AppointmentFormModalProps) {
  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title={appointment ? "Reschedule / edit appointment" : "Book appointment"}
        description={
          appointment
            ? `Update time, dentist, or reason for ${appointment.patient_name}.`
            : "Schedule a patient visit with an available dentist."
        }
        className="max-h-[90vh] max-w-xl overflow-y-auto"
      >
        <AppointmentForm
          {...props}
          appointment={appointment}
          onCancel={() => onOpenChange(false)}
          onSaved={(saved) => {
            onOpenChange(false);
            onSaved?.(saved);
          }}
        />
      </ModalContent>
    </Modal>
  );
}
