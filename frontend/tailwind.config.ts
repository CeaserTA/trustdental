import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Core Trust Dental DESIGN.md tokens
        background: "var(--td-background)",
        surface: "var(--td-surface)",
        "surface-subtle": "var(--td-surface-subtle)",
        border: "var(--td-border)",
        "border-strong": "var(--td-border-strong)",
        "text-primary": "var(--td-text-primary)",
        "text-secondary": "var(--td-text-secondary)",
        "text-muted": "var(--td-text-muted)",
        primary: {
          DEFAULT: "var(--td-primary)",
          hover: "var(--td-primary-hover)",
          foreground: "var(--td-on-primary)",
        },
        "primary-hover": "var(--td-primary-hover)",
        "on-primary": "var(--td-on-primary)",
        "primary-tint": "var(--td-primary-tint)",
        "primary-tint-text": "var(--td-primary-tint-text)",
        "primary-tint-border": "var(--td-primary-tint-border)",

        // Semantic status tokens
        "status-paid-bg": "var(--td-status-paid-bg)",
        "status-paid-text": "var(--td-status-paid-text)",
        "status-paid-border": "var(--td-status-paid-border)",
        "status-pending-bg": "var(--td-status-pending-bg)",
        "status-pending-text": "var(--td-status-pending-text)",
        "status-pending-border": "var(--td-status-pending-border)",
        "status-overdue-bg": "var(--td-status-overdue-bg)",
        "status-overdue-text": "var(--td-status-overdue-text)",
        "status-overdue-border": "var(--td-status-overdue-border)",
        "status-scheduled-bg": "var(--td-status-scheduled-bg)",
        "status-scheduled-text": "var(--td-status-scheduled-text)",
        "status-scheduled-border": "var(--td-status-scheduled-border)",
        "alert-danger-bg": "var(--td-alert-danger-bg)",
        "alert-danger-border": "var(--td-alert-danger-border)",
        "alert-danger-text": "var(--td-alert-danger-text)",

        // Dental chart tokens (from DESIGN.md)
        "tooth-healthy": "var(--td-tooth-healthy)",
        "tooth-cavity": "var(--td-tooth-cavity)",
        "tooth-cavity-border": "var(--td-tooth-cavity-border)",
        "tooth-filled": "var(--td-tooth-filled)",
        "tooth-filled-border": "var(--td-tooth-filled-border)",
        "tooth-missing": "var(--td-tooth-missing)",
        "tooth-missing-border": "var(--td-tooth-missing-border)",
        "tooth-planned": "var(--td-tooth-planned)",
        "tooth-planned-border": "var(--td-tooth-planned-border)",

        // shadcn/ui semantic aliases mapped strictly to DESIGN.md tokens
        foreground: "var(--td-text-primary)",
        card: {
          DEFAULT: "var(--td-surface)",
          foreground: "var(--td-text-primary)",
        },
        popover: {
          DEFAULT: "var(--td-surface)",
          foreground: "var(--td-text-primary)",
        },
        secondary: {
          DEFAULT: "var(--td-surface-subtle)",
          foreground: "var(--td-text-primary)",
        },
        muted: {
          DEFAULT: "var(--td-surface-subtle)",
          foreground: "var(--td-text-muted)",
        },
        accent: {
          DEFAULT: "var(--td-surface-subtle)",
          foreground: "var(--td-text-primary)",
        },
        destructive: {
          DEFAULT: "var(--td-alert-danger-text)",
          foreground: "var(--td-on-primary)",
        },
        input: "var(--td-border)",
        ring: "var(--td-primary)",
      },
      borderRadius: {
        sm: "4px",
        DEFAULT: "6px",
        md: "6px",
        lg: "6px",
        full: "9999px",
      },
      spacing: {
        xs: "4px",
        sm: "8px",
        md: "12px",
        lg: "16px",
        xl: "24px",
        "2xl": "32px",
      },
      fontFamily: {
        sans: ['"Inter"', "system-ui", "sans-serif"],
        title: ['"Inter"', "system-ui", "sans-serif"],
        metric: ['"Inter"', "system-ui", "sans-serif"],
        body: ['"Inter"', "system-ui", "sans-serif"],
        label: ['"Inter"', "system-ui", "sans-serif"],
        caption: ['"Inter"', "system-ui", "sans-serif"],
      },
      fontSize: {
        "page-title": [
          "24px",
          { lineHeight: "32px", letterSpacing: "-0.3px", fontWeight: "600" },
        ],
        "section-title": [
          "18px",
          { lineHeight: "26px", letterSpacing: "-0.2px", fontWeight: "600" },
        ],
        "card-title": [
          "16px",
          { lineHeight: "24px", letterSpacing: "-0.1px", fontWeight: "600" },
        ],
        "metric-value": [
          "24px",
          { lineHeight: "32px", letterSpacing: "-0.3px", fontWeight: "600" },
        ],
        "body-md": [
          "14px",
          { lineHeight: "20px", letterSpacing: "0px", fontWeight: "400" },
        ],
        "body-medium": [
          "14px",
          { lineHeight: "20px", letterSpacing: "0px", fontWeight: "500" },
        ],
        "body-semibold": [
          "14px",
          { lineHeight: "20px", letterSpacing: "0px", fontWeight: "600" },
        ],
        "label-lg": [
          "14px",
          { lineHeight: "20px", letterSpacing: "0px", fontWeight: "500" },
        ],
        "label-sm": [
          "12px",
          { lineHeight: "16px", letterSpacing: "0.1px", fontWeight: "500" },
        ],
        caption: [
          "12px",
          { lineHeight: "16px", letterSpacing: "0px", fontWeight: "400" },
        ],
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgba(15, 23, 42, 0.04)",
      },
      transitionDuration: {
        "state-change": "120ms",
        "panel-toggle": "180ms",
      },
      transitionDelay: {
        "state-change": "0ms",
        "panel-toggle": "0ms",
      },
      transitionTimingFunction: {
        "state-change": "ease-out",
        "panel-toggle": "cubic-bezier(0.2, 0, 0, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
