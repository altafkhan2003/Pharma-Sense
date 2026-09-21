export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#ecfdf9",
          100: "#d1faed",
          500: "#0d9488",
          600: "#0f766e",
          700: "#115e59",
        },
      },
      boxShadow: {
        card: "0 1px 3px rgb(15 23 42 / .07), 0 1px 2px rgb(15 23 42 / .04)",
      },
    },
  },
  plugins: [],
};
