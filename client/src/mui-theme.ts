import { createTheme } from "@mui/material/styles";

import { stage } from "./stage-theme";
/** Day = warm tabletop club, night = moonlit blue stage. */
export function theatreTheme(night: boolean, motion = "full", modern = false) {
  const day = !night;
  const floating = {
    fontFamily: stage.body,
    color: day ? "#202c44" : "#fff1d6",
    backgroundColor: day ? "#fff5e1" : "#162641",
    border: "1px solid " + (day ? "#b98a52" : "#d9b77e"),
    boxShadow: "0 3px " + (day ? "#946739" : "#09162e") + ", 0 8px 24px #080e2129",
  };
  return createTheme({
    motion: { reducedMotion: motion === "off" ? "always" : "system" },
    palette: day
      ? {
          mode: "light",
          primary: { main: "#263956", contrastText: "#f4faf6" },
          secondary: { main: stage.wine },
          background: { default: "#f2ecdf", paper: "#fffcf5" },
          text: { primary: "#1c2822", secondary: "#5e6a60" },
          divider: "#d9d3c6",
          action: { hover: "rgba(38, 57, 86, 0.08)", selected: "rgba(38, 57, 86, 0.14)" },
        }
      : {
          mode: "dark",
          primary: { main: "#263956", contrastText: "#f4faf6" },
          secondary: { main: stage.moon },
          background: { default: stage.midnight, paper: "#303d60" },
          text: { primary: "#e3e7f4", secondary: "#b2bdd6" },
          divider: "#c4cbea28",
          action: { hover: "rgba(38, 57, 86, 0.28)", selected: "rgba(38, 57, 86, 0.40)" },
        },
    shape: { borderRadius: 8 },
    transitions: modern ? {
      duration: {
        shortest: 160, shorter: 220, short: 260, standard: 320,
        complex: 460, enteringScreen: 460, leavingScreen: 280,
      },
      easing: {
        easeInOut: "cubic-bezier(0.65, 0, 0.35, 1)",
        easeOut: "cubic-bezier(0.22, 1, 0.36, 1)",
        easeIn: "cubic-bezier(0.4, 0, 0.7, 0.2)",
        sharp: "cubic-bezier(0.4, 0, 0.6, 1)",
      },
    } : undefined,
    typography: {
      fontFamily: stage.body,
      button: { textTransform: "none", fontWeight: 600, letterSpacing: 0.2 },
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            minWidth: 0,
            padding: "9px 16px",
            borderRadius: 8,
            fontSize: 12,
            lineHeight: 1.35,
            "& .MuiButton-startIcon": { marginRight: 7, marginLeft: 0 },
          },
          sizeSmall: { padding: "6px 12px", fontSize: 11 },
          contained: {
            boxShadow: day ? "0 3px 0 #0f1e36" : "0 3px 0 #a98e62",
          },
          outlined: { borderColor: day ? "#9e845a33" : "#c4cbea33" },
          text: { padding: "7px 10px" },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: { borderRadius: 8, padding: 9 },
          sizeSmall: { padding: 6 },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { borderRadius: 8, fontSize: 11, height: 26 },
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
            borderRadius: 8,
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
        defaultProps: {
          // Fade the backdrop separately from the panel’s scale transition.
          slotProps: motion === "full" ? modern ? {
            backdrop: { transitionDuration: { enter: 240, exit: 280 } },
            transition: { easing: { enter: "cubic-bezier(0.22, 1, 0.36, 1)", exit: "cubic-bezier(0.4, 0, 0.7, 0.2)" } },
          } : {
            backdrop: { transitionDuration: { enter: 155, exit: 225 } },
            transition: { easing: { enter: "cubic-bezier(.08,1,.15,1)", exit: "cubic-bezier(.75,0,.95,.4)" } },
          } : {},
          transitionDuration: motion === "off" ? 0 : motion === "simple"
            ? modern ? { enter: 200, exit: 140 } : { enter: 140, exit: 100 }
            : modern ? { enter: 460, exit: 280 } : { enter: 420, exit: 230 },
        },
        styleOverrides: {
          root: {
            "& .MuiBackdrop-root": {
              backgroundColor: "rgba(9, 17, 30, .58)",
              backdropFilter: "blur(6px)",
            },
          },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: {
            ...floating,
            fontSize: 13,
            lineHeight: 1.55,
            padding: "7px 10px",
            borderRadius: 9,

          },
          arrow: { color: floating.backgroundColor },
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
          root: {
            ...floating, borderRadius: 10, fontSize: 14, alignItems: "center", overflowWrap: "anywhere",
            "& .MuiAlert-icon": { color: day ? "#245854" : "#f6ce86" },
            "& .MuiAlert-action": { paddingTop: 0 },
            "& .MuiIconButton-root:hover": { color: floating.color },
          },
        },
      },
      MuiPaper: {
        styleOverrides: { root: { backgroundImage: "none" } },
      },
    },
  });
}
