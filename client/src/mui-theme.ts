import { createTheme } from "@mui/material/styles";

const fontFamily =
  '"Manrope Variable", "Noto Sans SC Variable", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';

/** Day = warm tabletop club, night = moonlit blue stage. */
export function theatreTheme(night: boolean) {
  const day = !night;
  return createTheme({
    palette: day
      ? {
          mode: "light",
          primary: { main: "#326b53", contrastText: "#fff8e8" },
          secondary: { main: "#95622e" },
          background: { default: "#f2ecdf", paper: "#fffcf5" },
          text: { primary: "#35483e", secondary: "#707b6d" },
          divider: "#9e845a30",
          action: { hover: "rgba(50, 107, 83, 0.08)", selected: "rgba(50, 107, 83, 0.14)" },
        }
      : {
          mode: "dark",
          primary: { main: "#e2c995", contrastText: "#30384f" },
          secondary: { main: "#b2bdd6" },
          background: { default: "#293858", paper: "#303d60" },
          text: { primary: "#e3e7f4", secondary: "#b2bdd6" },
          divider: "#c4cbea28",
          action: { hover: "rgba(226, 201, 149, 0.10)", selected: "rgba(226, 201, 149, 0.18)" },
        },
    shape: { borderRadius: 12 },
    typography: {
      fontFamily,
      button: { textTransform: "none", fontWeight: 600, letterSpacing: 0.2 },
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            minWidth: 0,
            padding: "9px 16px",
            borderRadius: 12,
            fontSize: 12,
            lineHeight: 1.35,
            "& .MuiButton-startIcon": { marginRight: 7, marginLeft: 0 },
          },
          sizeSmall: { padding: "6px 12px", fontSize: 11 },
          contained: {
            boxShadow: day ? "0 3px 0 #214d3a" : "0 3px 0 #a98e62",
          },
          outlined: { borderColor: day ? "#9e845a33" : "#c4cbea33" },
          text: { padding: "7px 10px" },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: { borderRadius: 11, padding: 9 },
          sizeSmall: { padding: 6 },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { borderRadius: 999, fontSize: 11, height: 26 },
          outlined: { borderColor: day ? "#9e845a33" : "#c4cbea33" },
        },
      },
      MuiTabs: {
        styleOverrides: {
          root: { minHeight: 40 },
          indicator: { height: 2, borderRadius: 2 },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            minWidth: 0,
            minHeight: 40,
            padding: "10px 0",
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: 0.3,
            textTransform: "none",
          },
        },
      },
      MuiSlider: {
        styleOverrides: {
          root: { height: 3, padding: "12px 0" },
          thumb: { width: 14, height: 14 },
          rail: { opacity: 0.35 },
          track: { border: "none" },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            textTransform: "none",
            fontSize: 11,
            fontWeight: 600,
            borderRadius: 999,
            borderColor: day ? "#9e845a33" : "#c4cbea33",
            padding: "6px 13px",
            color: "inherit",
            "&.Mui-selected": {
              color: day ? "#35483e" : "#30384f",
              backgroundColor: day ? "#fffcf5" : "#e2c995",
              "&:hover": {
                backgroundColor: day ? "#fffcf5" : "#e2c995",
              },
            },
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            backgroundImage: "none",
            borderRadius: 24,
            border: day ? "1px solid #9e845a33" : "1px solid #c4cbea28",
            boxShadow: "0 30px 100px rgba(23, 43, 53, 0.28)",
          },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: {
            fontSize: 11,
            lineHeight: 1.55,
            padding: "7px 10px",
            borderRadius: 9,
            backgroundColor: day ? "#26382e" : "#172038",
          },
          arrow: { color: day ? "#26382e" : "#172038" },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 10,
            fontSize: 12,
            backgroundColor: day ? "#fffcf5" : "#293858",
          },
          notchedOutline: { borderColor: day ? "#9e845a33" : "#c4cbea33" },
        },
      },
      MuiInputLabel: {
        styleOverrides: { root: { fontSize: 12 } },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: { borderRadius: 10, padding: "12px 10px" },
        },
      },
      MuiAlert: {
        styleOverrides: {
          root: { borderRadius: 12, fontSize: 12 },
        },
      },
      MuiPaper: {
        styleOverrides: { root: { backgroundImage: "none" } },
      },
    },
  });
}
