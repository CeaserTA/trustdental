import * as React from "react";
import { useNavigate } from "react-router-dom";
import { Clock } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";

const DEFAULT_IDLE_WARNING_MS = 28 * 60 * 1000; // Warn after 28 minutes of inactivity
const DEFAULT_GRACE_SECONDS = 120; // 2 minutes countdown before automatic sign-out

export interface SessionTimeoutWarningProps {
  idleWarningMs?: number;
  graceSeconds?: number;
}

export function SessionTimeoutWarning({
  idleWarningMs = DEFAULT_IDLE_WARNING_MS,
  graceSeconds = DEFAULT_GRACE_SECONDS,
}: SessionTimeoutWarningProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [warningOpen, setWarningOpen] = React.useState(false);
  const [secondsLeft, setSecondsLeft] = React.useState(graceSeconds);

  const handleAutoSignOut = React.useCallback(async () => {
    setWarningOpen(false);
    await logout();
    navigate("/login?reason=timeout", { replace: true });
  }, [logout, navigate]);

  // Reset inactivity timer on user interaction while warning is closed
  React.useEffect(() => {
    if (!user || warningOpen) return;

    let timer: ReturnType<typeof setTimeout>;
    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setSecondsLeft(graceSeconds);
        setWarningOpen(true);
      }, idleWarningMs);
    };

    const events: (keyof WindowEventMap)[] = [
      "mousemove",
      "keydown",
      "click",
      "scroll",
      "touchstart",
    ];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [user, warningOpen, idleWarningMs, graceSeconds]);

  // Countdown while warning modal is visible
  React.useEffect(() => {
    if (!warningOpen) return;
    if (secondsLeft <= 0) {
      void handleAutoSignOut();
      return;
    }
    const tick = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(tick);
  }, [warningOpen, secondsLeft, handleAutoSignOut]);

  if (!user) return null;

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, "0");

  return (
    <Modal open={warningOpen} onOpenChange={(open) => !open && setWarningOpen(false)}>
      <ModalContent
        title="Session timeout warning"
        description="For patient record security, inactive sessions are signed out automatically."
      >
        <div className="flex items-center gap-md rounded border border-status-pending-border bg-status-pending-bg px-lg py-md text-status-pending-text">
          <Clock className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <p className="font-body text-body-md">
            You will be signed out in{" "}
            <strong className="font-body text-body-semibold tabular-nums">
              {mins}:{secs}
            </strong>{" "}
            unless you stay signed in.
          </p>
        </div>

        <ModalFooter>
          <Button variant="secondary" onClick={handleAutoSignOut}>
            Sign out now
          </Button>
          <Button variant="primary" onClick={() => setWarningOpen(false)}>
            Stay signed in
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
