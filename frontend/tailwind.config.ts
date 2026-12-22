import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        paper: "var(--paper)",
        sheet: "var(--sheet)",
        ink: "var(--ink)",
        muted: "var(--muted)",
        cobalt: "var(--cobalt)",
        alert: "var(--alert)",
      },
      borderColor: {
        rule: "var(--rule)",
      },
      fontFamily: {
        serif: [
          "var(--font-newsreader)",
          "var(--font-noto-gujarati)",
          "var(--font-noto-devanagari)",
          "Georgia",
          "serif",
        ],
        sans: [
          "var(--font-inter-tight)",
          "var(--font-noto-gujarati)",
          "var(--font-noto-devanagari)",
          "system-ui",
          "sans-serif",
        ],
      },
      borderRadius: {
        none: "0px",
        sm: "2px",
      },
      transitionTimingFunction: {
        editorial: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
