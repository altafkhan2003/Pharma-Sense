export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Roboto", "sans-serif"] },
      colors: {
        brand: {
          50: "#e6f4ff",
          100: "#d0e9ff",
          500: "#095ccd",
          600: "#095ccd",
          700: "#074eae",
        },
      },
    },
  },
  plugins: [],
};
