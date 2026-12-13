import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { 0: "#080A10", 1: "#10131D", 2: "#191D29", 3: "#232838" },
        fg: { DEFAULT: "#F5F5FA", 2: "#A1A6B8", 3: "#6B7085" },
        accent: { DEFAULT: "rgb(var(--accent) / <alpha-value>)", 2: "#79DCE8" },
        ok: "#55D6A0",
        bad: "#FF647C",
        warn: "#F2C46D",
      },
      fontFamily: {
        sans: ["var(--font-geist-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
      },
      fontSize: {
        // editorial scale
        display: ["clamp(3rem, 8vw, 6.5rem)", { lineHeight: "0.92", letterSpacing: "-0.045em", fontWeight: "600" }],
        title: ["1.75rem", { lineHeight: "1.15", letterSpacing: "-0.025em", fontWeight: "600" }],
        heading: ["1.0625rem", { lineHeight: "1.3", letterSpacing: "-0.01em", fontWeight: "600" }],
        label: ["0.8125rem", { lineHeight: "1.2", letterSpacing: "0", fontWeight: "500" }],
        meta: ["0.6875rem", { lineHeight: "1.2", letterSpacing: "0.06em", fontWeight: "500" }],
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.22, 1, 0.36, 1)",
        spring: "cubic-bezier(0.34, 1.4, 0.64, 1)",
      },
    },
  },
  plugins: [],
} satisfies Config;
