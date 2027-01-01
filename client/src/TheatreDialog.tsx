import IconButton from "@mui/material/IconButton";
import DialogContent from "@mui/material/DialogContent";
import { stageStyle } from "./stage-theme";
import { createContext, useContext, useLayoutEffect, useRef, useState, type RefObject } from "react";
import Dialog, { type DialogProps } from "@mui/material/Dialog";

// MUI keeps the portal alive while fading out. Keep its last page (including
// the matching dimensions) until that point, but never delay the close action.
export function useExitContent(value: string | null) {
  const [last, setLast] = useState(value);
  if (value && value !== last) setLast(value);
  return value || last;
}

const DismissGuard = createContext<RefObject<(()=>boolean)|null>|null>(null);
/** Register an optional guard only for the dialog which owns this editor. */
export function useDialogDismissGuard(guard:()=>boolean,enabled:boolean) {
  const slot=useContext(DismissGuard);
  useLayoutEffect(()=>{
    if(!slot||!enabled)return;
    slot.current=guard;
    return ()=>{if(slot.current===guard)slot.current=null;};
  },[slot,guard,enabled]);
}
type TheatreDialogProps = Pick<DialogProps, "open" | "children" | "fullWidth" | "maxWidth"> & {
  "aria-label": string;
  night: boolean;
  onDismiss: () => void;
  busy?: boolean;
  closeLabel?: string;
  onExited?: () => void;
  width?: number;
  panelClass?: string;
  bodyClass?: string;
  pageKey?: string | null;
};

export function TheatreDialog({
  open, children, night, busy, onDismiss, closeLabel = "关闭", onExited,
  width, panelClass = "", bodyClass = "", pageKey, "aria-label": label, ...props
}: TheatreDialogProps) {
  const guard=useRef<(()=>boolean)|null>(null);
  const dismiss = () => {
    if (open && !busy && (!guard.current || guard.current())) onDismiss();
  };
  return (
    <Dialog {...props} open={open} onClose={dismiss}
      className={open ? "dialog-present" : "dialog-leaving"}
      slotProps={{
        transition: onExited ? { onExited } : undefined,
        paper: {
          "aria-label": label,
          style: stageStyle,
          className: ["theatre-dialog", panelClass, night && "is-night"].filter(Boolean).join(" "),
          sx: width ? { width, maxWidth: "calc(100% - 32px)" } : undefined,
        },
      }}
    >
      <IconButton className="dialog-close" disabled={busy} aria-label={closeLabel} onClick={dismiss}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="m6 6 12 12M6 18 18 6" />
        </svg>
      </IconButton>
      <DialogContent key={pageKey} className={("dialog-body " + bodyClass).trim()}>
        <DismissGuard.Provider value={guard}>{children}</DismissGuard.Provider>
      </DialogContent>
    </Dialog>
  );
}
