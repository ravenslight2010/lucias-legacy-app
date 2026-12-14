import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useRef, useState } from "react";
import {
  BarChart2,
  Bell,
  Blend,
  Boxes,
  ClipboardList,
  Compass,
  Droplets,
  Factory,
  Layers,
  LifeBuoy,
  ListChecks,
  Package,
  Settings,
  Sparkles,
  CalendarPlus,
  Warehouse,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

// Plain-language overview of the app shown automatically on a user's first
// login and reopenable any time from the header menu. The copy and structure
// are kept identical to the mobile "Get Started" modal for parity.

type Entry = { icon: LucideIcon; label: string; desc: string };

const TABS: Entry[] = [
  {
    icon: Factory,
    label: "Run",
    desc: "Set up the current run (brand, flavor, cases) and track live progress, timing, and stoppages.",
  },
  {
    icon: Layers,
    label: "Dough / Crusts",
    desc: "See how many dough batches or crust trays you need and when to start the next batch.",
  },
  {
    icon: Droplets,
    label: "Sauce",
    desc: "Sauce batches and barrels required for the run.",
  },
  {
    icon: ListChecks,
    label: "Frontline",
    desc: "Cheese, applicators, and pepperoni amounts for the line.",
  },
  {
    icon: Package,
    label: "Packaging",
    desc: "Circles, shippers, and cartons needed to pack the run.",
  },
  {
    icon: Warehouse,
    label: "Warehouse",
    desc: "Prepare materials and packaging for production.",
  },
];

const MENU: Entry[] = [
  { icon: BarChart2, label: "Stoppages", desc: "Log downtime and review production interruptions." },
  { icon: BarChart2, label: "Summary", desc: "Review shift totals and exports." },
  { icon: ClipboardList, label: "Inventory", desc: "Review stock and maintain inventory records." },
  { icon: Sparkles, label: "Operations Insights", desc: "Review operational summaries, anomaly checks, schedule order, and import tools." },
  { icon: Blend, label: "Mix Plan", desc: "Review the upcoming mix plan." },
  { icon: Bell, label: "Alerts & Floor Mode", desc: "Manage alert preferences and floor-mode options." },
  { icon: Settings, label: "Setup", desc: "Review run configuration and recipes." },
  { icon: Settings, label: "Settings", desc: "Manage app and factory options available to your role." },
  { icon: LifeBuoy, label: "Report an issue", desc: "Submit a report for authorized reviewers." },
];

function EntryRow({ icon: Icon, label, desc }: Entry) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
    </div>
  );
}

export default function GetStartedDialog({
  open,
  onOpenChange,
  onDismiss,
  onStartTour,
  canManageSchedule,
  canReviewIncidents,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called when the user actively dismisses the overview (button or close), so
  // the caller can mark it seen. Fired once per dismissal.
  onDismiss: () => Promise<void>;
  // Launch the step-by-step guided tour from within the overview.
  onStartTour: () => void;
  canManageSchedule: boolean;
  canReviewIncidents: boolean;
}) {
  const [isAcknowledging, setIsAcknowledging] = useState(false);
  const [acknowledgementFailed, setAcknowledgementFailed] = useState(false);
  const acknowledgementInFlight = useRef(false);

  const acknowledgeAndClose = async (afterClose?: () => void) => {
    if (acknowledgementInFlight.current) return;
    acknowledgementInFlight.current = true;
    setIsAcknowledging(true);
    setAcknowledgementFailed(false);
    try {
      await onDismiss();
      onOpenChange(false);
      afterClose?.();
    } catch {
      setAcknowledgementFailed(true);
    } finally {
      acknowledgementInFlight.current = false;
      setIsAcknowledging(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          onOpenChange(true);
        } else {
          void acknowledgeAndClose();
        }
      }}
    >
      <DialogContent
        className="max-h-[85vh] overflow-y-auto sm:max-w-lg"
        aria-busy={isAcknowledging}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Boxes className="h-5 w-5 text-primary" /> Welcome to Production Run Calculator
          </DialogTitle>
          <DialogDescription>
            Plan, run, and track your pizza production line — from dough and sauce
            to packaging and warehouse — all in one place.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              The main tabs
            </h3>
            <div className="space-y-3">
              {TABS.map((e) => (
                <EntryRow key={e.label} {...e} />
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              More in the menu
            </h3>
            <div className="space-y-3">
              {MENU.slice(0, 6).map((e) => (
                <EntryRow key={e.label} {...e} />
              ))}
              <EntryRow
                icon={CalendarPlus}
                label="Schedule"
                desc={canManageSchedule
                  ? "Plan future production days."
                  : "A schedule manager plans future production days."}
              />
              {MENU.slice(6).map((e) => (
                <EntryRow key={e.label} {...e} />
              ))}
              {canReviewIncidents && (
                <EntryRow
                  icon={LifeBuoy}
                  label="Reported issues"
                  desc="Review submitted reports when your access allows it."
                />
              )}
            </div>
          </section>
        </div>

        {acknowledgementFailed && (
          <p role="alert" className="text-sm text-destructive">
            We couldn’t save that this overview was seen. Check your connection and try again.
          </p>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            variant="outline"
            onClick={() => void acknowledgeAndClose(onStartTour)}
            disabled={isAcknowledging}
          >
            <Compass className="mr-2 h-4 w-4" />{" "}
            {isAcknowledging ? "Saving..." : "Take a guided tour"}
          </Button>
          <Button onClick={() => void acknowledgeAndClose()} disabled={isAcknowledging}>
            {isAcknowledging ? "Saving..." : "Get started"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
