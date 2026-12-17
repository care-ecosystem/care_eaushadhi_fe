const colors = require("tailwindcss/colors");

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ["class"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Figtree Variable", "sans-serif"],
      },
      colors: {
        // Theme tokens. Each reads care_fe's variable (set on <html> by its
        // careui.css), so the plugin follows the user's appearance settings:
        // colour-blind themes and high contrast. The fallback is care_fe's default
        // light value, for when the host does not define the variable.
        primary: {
          DEFAULT: "var(--primary, oklch(43.2% 0.095 166.913))",
          foreground: "var(--primary-foreground, oklch(97.9% 0.021 166.113))",
          50: "var(--primary-50, oklch(97.9% 0.021 166.113))",
          100: "var(--primary-100, oklch(95% 0.052 163.051))",
          200: "var(--primary-200, oklch(90.5% 0.093 164.15))",
          300: "var(--primary-300, oklch(84.5% 0.143 164.978))",
          400: "var(--primary-400, oklch(76.5% 0.177 163.223))",
          500: "var(--primary-500, oklch(69.6% 0.17 162.48))",
          600: "var(--primary-600, oklch(59.6% 0.145 163.225))",
          700: "var(--primary-700, oklch(50.8% 0.118 165.612))",
          800: "var(--primary-800, oklch(43.2% 0.095 166.913))",
          900: "var(--primary-900, oklch(37.8% 0.077 168.94))",
          950: "var(--primary-950, oklch(26.2% 0.051 172.552))",
        },
        secondary: {
          // The 50–950 scale stays fixed: care_fe pins it to neutral grays.
          DEFAULT: "var(--secondary, oklch(97% 0 none))",
          foreground: "var(--secondary-foreground, oklch(20.5% 0 none))",
          50: "oklch(98.5% 0 none)",
          100: "oklch(97% 0 none)",
          200: "oklch(92.2% 0 none)",
          300: "oklch(87% 0 none)",
          400: "oklch(70.8% 0 none)",
          500: "oklch(55.6% 0 none)",
          600: "oklch(43.9% 0 none)",
          700: "oklch(37.1% 0 none)",
          800: "oklch(26.9% 0 none)",
          900: "oklch(20.5% 0 none)",
          950: "oklch(14.5% 0 none)",
        },
        background: "var(--background, #fff)",
        foreground: "var(--foreground, oklch(14.5% 0 none))",
        muted: "var(--muted, oklch(97% 0 none))",
        "soft-background": "var(--soft-background, oklch(98.5% 0 none))",
        "muted-background": "var(--muted-background, oklch(97% 0 none))",
        "strong-background": "var(--strong-background, oklch(92.2% 0 none))",
        "muted-foreground": "var(--muted-foreground, oklch(37.1% 0 none))",
        "soft-foreground": "var(--soft-foreground, oklch(43.9% 0 none))",
        border: "var(--border, oklch(92.2% 0 none))",
        "strong-border": "var(--strong-border, oklch(87% 0 none))",
        "soft-border": "var(--soft-border, oklch(97% 0 none))",
        "stronger-border": "var(--stronger-border, oklch(70.8% 0 none))",
        "placeholder-foreground":
          "var(--placeholder-foreground, oklch(55.6% 0 none))",
        input: "var(--input, oklch(87% 0 none))",
        ring: "var(--ring, oklch(59.6% 0.145 163.225))",
        card: "var(--card, #fff)",
        "card-foreground": "var(--card-foreground, oklch(14.5% 0 none))",
        popover: "var(--popover, #fff)",
        "popover-foreground": "var(--popover-foreground, oklch(14.5% 0 none))",
        accent: "var(--accent, oklch(97% 0 none))",
        "accent-foreground": "var(--accent-foreground, oklch(20.5% 0 none))",
        destructive: "var(--destructive, oklch(57.7% 0.245 27.325))",
        "destructive-foreground":
          "var(--destructive-foreground, oklch(97.1% 0.013 17.38))",
        "disabled-foreground": "var(--disabled-foreground, oklch(87% 0 none))",
        "inverse-foreground": "var(--inverse-foreground, #fff)",
        "inverse-border": "var(--inverse-border, #fff)",
        danger: colors.red,
        warning: colors.amber,
        alert: colors.violet,
      },
      scale: {
        25: "0.25",
        175: "1.75",
        200: "2",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "fill-up": {
          "0%": {
            maskPosition: "0% 100%",
            WebkitMaskPosition: "0% 100%",
          },
          "100%": {
            maskPosition: "0% 0%",
            WebkitMaskPosition: "0% 0%",
          },
        },
        // From care_fe's careui.css; used by Sheet when a non-dismissible
        // sheet's backdrop is clicked.
        "sheet-shake": {
          "0%, 100%": { transform: "translateX(0) rotate(0deg)" },
          "15%": { transform: "translateX(-4px) rotate(-6deg)" },
          "30%": { transform: "translateX(4px) rotate(6deg)" },
          "45%": { transform: "translateX(-3px) rotate(-4deg)" },
          "60%": { transform: "translateX(3px) rotate(4deg)" },
          "75%": { transform: "translateX(-2px) rotate(-2deg)" },
          "90%": { transform: "translateX(2px) rotate(2deg)" },
        },
      },
      animation: {
        "fill-up": "fill-up 2s ease-out forwards",
        "sheet-shake": "sheet-shake 0.4s ease",
      },
    },
  },
  corePlugins: {
    preflight: false,
  },
  content: ["./src/**/*.{html,js,jsx,ts,tsx}"],
  plugins: [
    require("@tailwindcss/forms"),
    require("@tailwindcss/typography"),
    require("@tailwindcss/container-queries"),
  ],
};
