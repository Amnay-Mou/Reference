import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          primary: "#7D3BDF",
          topbar: "#6932BB",
          accent: "#E6007B",
          hover: "#6C31C5",
          light: "#F5EEFD",
        },
        surface: {
          canvas: "#F8F9FB",
          card: "#FFFFFF",
          subtle: "#F4F5F7",
        },
        border: {
          neutral: "#E0E0E2",
          light: "#F1F1F2",
          focus: "#7D3BDF",
        },
        text: {
          primary: "#1D1D1D",
          secondary: "#646464",
          muted: "#8C8C8C",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
      },
      boxShadow: {
        card: "0 1px 3px 0 rgba(0, 0, 0, 0.05), 0 1px 2px 0 rgba(0, 0, 0, 0.03)",
        dropdown: "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.05)",
      },
      borderRadius: {
        pill: "1000px",
      },
    },
  },
  plugins: [],
};

export default config;
