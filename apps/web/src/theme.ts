import { createTheme, type MantineColorsTuple } from "@mantine/core";

const teal: MantineColorsTuple = [
  "#e6f5f4",
  "#c5e8e6",
  "#9ad6d3",
  "#6bc2bd",
  "#3fada7",
  "#1a9e9b",
  "#0e7c7b",
  "#0a5f5e",
  "#084a49",
  "#042625",
];

/** Touch Manager operator UI — dark industrial control surface, teal accent. */
export const theme = createTheme({
  primaryColor: "teal",
  primaryShade: { light: 6, dark: 4 },
  defaultRadius: "md",
  fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
  headings: {
    fontFamily: '"Space Grotesk", system-ui, sans-serif',
    fontWeight: "600",
  },
  colors: {
    teal,
    dark: [
      "#C1C2C5",
      "#A6A7AB",
      "#909296",
      "#5C5F66",
      "#373A40",
      "#2C2E33",
      "#1A1B1E",
      "#141517",
      "#101113",
      "#0B0C0D",
    ],
  },
  black: "#0a0c0e",
  white: "#f1f3f5",
  components: {
    Button: {
      defaultProps: { radius: "md" },
    },
    Paper: {
      defaultProps: {
        withBorder: true,
        radius: "md",
        p: "md",
        bg: "dark.7",
      },
    },
    NavLink: {
      defaultProps: {
        style: { borderRadius: 8 },
      },
    },
    AppShell: {
      styles: {
        main: {
          background: "transparent",
        },
      },
    },
  },
});
