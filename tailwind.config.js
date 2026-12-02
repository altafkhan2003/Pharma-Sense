export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Roboto", "sans-serif"] },
      colors: {
        slate: {
          50: "#f4f7ff",
          100: "#eef3fc",
          200: "#dce5f2",
          400: "#617390",
          500: "#506381",
          600: "#506381",
          800: "#14254a",
        },
        brand: {
          50: "#edf4ff",
          100: "#dbe9ff",
          500: "#1859d3",
          600: "#1859d3",
          700: "#1148b2",
        },
      },
    },
  },
  plugins: [],
};
