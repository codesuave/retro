import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  safelist: [{ pattern: /^theme-atmosphere__/ }],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-space)", "sans-serif"],
        display: ["var(--font-fraunces)", "serif"]
      },
      colors: {
        retro: {
          ink: "#0f172a",
          mist: "#f8f7f2",
          sun: "#ffb347",
          storm: "#7f8acb",
          seed: "#6bcf9d",
          coral: "#ff7a59"
        }
      },
      boxShadow: {
        bloom: "0 18px 45px rgba(15, 23, 42, 0.15)",
        note: "0 10px 24px rgba(15, 23, 42, 0.12)",
        glow: "0 0 0 1px rgba(255, 255, 255, 0.7), 0 8px 25px rgba(15, 23, 42, 0.15)"
      },
      keyframes: {
        float: {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%": { transform: "translateY(-6px)" }
        },
        drift: {
          "0%": { transform: "translate3d(0, 0, 0)" },
          "50%": { transform: "translate3d(10px, -6px, 0)" },
          "100%": { transform: "translate3d(0, 0, 0)" }
        },
        popIn: {
          "0%": { opacity: "0", transform: "translateY(12px) scale(0.96)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" }
        },
        pulseGlow: {
          "0%, 100%": { boxShadow: "0 0 0 0 rgba(255, 179, 71, 0.5)" },
          "50%": { boxShadow: "0 0 0 12px rgba(255, 179, 71, 0.0)" }
        }
      },
      animation: {
        float: "float 6s ease-in-out infinite",
        drift: "drift 10s ease-in-out infinite",
        popIn: "popIn 0.45s ease-out",
        pulseGlow: "pulseGlow 2.5s ease-out infinite"
      }
    }
  },
  plugins: []
};

export default config;
