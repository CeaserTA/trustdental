import * as React from "react";
import * as ToastPrimitive from "@radix-ui/react-toast";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastVariant = "success" | "error" | "info";

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
  action?: {
    label: string;
    onClick: () => void;
  };
}

interface ToastContextValue {
  toast: (item: Omit<ToastItem, "id">) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);

  const toast = React.useCallback((item: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setItems((prev) => [...prev, { ...item, id }]);
  }, []);

  const remove = React.useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      <ToastPrimitive.Provider swipeDirection="right" duration={4500}>
        {children}
        {items.map((item) => {
          const variant = item.variant ?? "info";
          return (
            <ToastPrimitive.Root
              key={item.id}
              open
              onOpenChange={(open) => {
                if (!open) remove(item.id);
              }}
              className={cn(
                "flex items-start justify-between gap-md rounded border bg-surface p-lg shadow-xs",
                variant === "success" && "border-status-paid-border",
                variant === "error" && "border-alert-danger-border bg-alert-danger-bg",
                variant === "info" && "border-border"
              )}
            >
              <div className="flex items-start gap-md">
                {variant === "success" ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-status-paid-text"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : variant === "error" ? (
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-alert-danger-text"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Info
                    className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
                <div className="flex flex-col gap-xs">
                  <ToastPrimitive.Title
                    className={cn(
                      "font-body text-body-semibold",
                      variant === "error" ? "text-alert-danger-text" : "text-text-primary"
                    )}
                  >
                    {item.title}
                  </ToastPrimitive.Title>
                  {item.description ? (
                    <ToastPrimitive.Description
                      className={cn(
                        "font-body text-body-md",
                        variant === "error" ? "text-alert-danger-text" : "text-text-secondary"
                      )}
                    >
                      {item.description}
                    </ToastPrimitive.Description>
                  ) : null}
                  {item.action ? (
                    <div className="pt-xs">
                      <button
                        type="button"
                        onClick={() => {
                          item.action?.onClick();
                          remove(item.id);
                        }}
                        className="inline-flex items-center rounded border border-primary bg-primary px-sm py-xs font-label text-label-sm text-on-primary hover:bg-primary-hover"
                      >
                        {item.action.label}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
              <ToastPrimitive.Close
                aria-label="Dismiss notification"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-surface-subtle hover:text-text-primary"
              >
                <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport className="fixed bottom-xl right-xl z-50 flex w-full max-w-sm flex-col gap-sm outline-none" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}
