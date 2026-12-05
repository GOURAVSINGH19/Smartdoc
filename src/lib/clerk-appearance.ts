import type { ComponentProps } from "react";
import type { ClerkProvider } from "@clerk/nextjs";

type Appearance = NonNullable<ComponentProps<typeof ClerkProvider>["appearance"]>;

export const clerkAppearance: Appearance = {
  options: { logoPlacement: "none", socialButtonsPlacement: "top" },
  variables: {
    colorPrimary: "var(--primary-bg)",
    colorPrimaryForeground: "var(--primary-fg)",
    colorBackground: "var(--surface)",
    colorForeground: "var(--title)",
    colorMutedForeground: "var(--text-muted)",
    colorMuted: "var(--fill-1)",
    colorInput: "var(--fill-1)",
    colorInputForeground: "var(--text)",
    colorNeutral: "var(--text)",
    colorBorder: "var(--line)",
    colorRing: "var(--accent)",
    colorDanger: "var(--danger)",
    colorSuccess: "var(--success)",
    colorWarning: "var(--warning)",
    colorShadow: "rgba(0, 0, 0, 0.4)",
    colorModalBackdrop: "var(--backdrop)",
    fontFamily: "var(--font-inter), -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    fontSize: "13px",
    borderRadius: "12px",
  },
  elements: {
    cardBox: {
      boxShadow: "var(--shadow-card)",
      borderRadius: "16px",
    },
    card: { backgroundColor: "var(--surface)" },
    footer: { background: "var(--footer-bg)" },
    headerTitle: { fontSize: "22px", lineHeight: "29px", fontWeight: 500, letterSpacing: "-0.22px" },
    headerSubtitle: { fontSize: "13px" },
    formButtonPrimary: {
      height: "40px",
      borderRadius: "26px",
      fontSize: "13px",
      fontWeight: 500,
      boxShadow: "var(--shadow-btn)",
      textTransform: "none",
    },
    formFieldInput: { height: "40px", borderRadius: "26px", paddingInline: "16px" },
    socialButtonsBlockButton: {
      height: "40px",
      borderRadius: "26px",
      backgroundColor: "var(--fill-1)",
      boxShadow: "var(--shadow-ctl)",
      "&:hover": { backgroundColor: "var(--fill-4)" },
    },
    footerActionLink: { color: "var(--accent)", fontWeight: 500 },
    userButtonPopoverCard: { backgroundColor: "var(--panel)" },
  },
};
