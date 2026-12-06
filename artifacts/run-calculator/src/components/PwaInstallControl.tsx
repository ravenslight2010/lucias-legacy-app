import type { RefObject } from "react";
import { Download } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { getInstallInstructions } from "../pwaInstall";

export function PwaInstallMenuEntry({
  installed,
  promptAvailable,
  onSelect,
}: {
  installed: boolean;
  promptAvailable: boolean;
  onSelect: () => void;
}) {
  if (installed) return null;
  return (
    <DropdownMenuItem
      aria-label="Install app"
      data-testid="menu-install-app"
      onSelect={onSelect}
    >
      <Download className="mr-2 h-4 w-4" aria-hidden="true" />
      <span>Install app</span>
      <span className="ml-auto text-xs text-muted-foreground">
        {promptAvailable ? "Install" : "Instructions"}
      </span>
    </DropdownMenuItem>
  );
}

export function PwaInstallGuidanceDialog({
  open,
  onOpenChange,
  isIOS,
  userAgent,
  returnFocusRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isIOS: boolean;
  userAgent: string;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[calc(100vw-2rem)] max-w-lg gap-4 p-4 sm:p-6 [&>button:last-child]:min-h-[48px] [&>button:last-child]:min-w-[48px]"
        style={{
          width: "min(32rem, calc(100vw - 32px))",
          maxWidth: "calc(100vw - 32px)",
        }}
        data-testid="install-guidance-dialog"
        onCloseAutoFocus={(event) => {
          if (!returnFocusRef) return;
          event.preventDefault();
          window.requestAnimationFrame(() => returnFocusRef.current?.focus());
        }}
      >
        <DialogHeader className="pr-7">
          <DialogTitle>Install Run Calculator</DialogTitle>
          <DialogDescription>
            Add this app from your browser for quicker access.
          </DialogDescription>
        </DialogHeader>
        <p
          className="rounded-md border border-border/70 p-3 text-sm leading-relaxed"
          data-testid="install-guidance"
        >
          {getInstallInstructions({ ios: isIOS, userAgent })}
        </p>
        <div className="flex justify-end">
          <button
            type="button"
            className="min-h-[48px] rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            onClick={() => onOpenChange(false)}
          >
            Got it
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
