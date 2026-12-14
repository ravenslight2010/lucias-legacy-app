import { useState, useEffect, useRef } from "react";
import type { Mix } from "@workspace/mixes";
import { toast } from "@/hooks/use-toast";
import { StaleMixSnapshotError } from "@/mixes";

interface Props {
  mix: Mix;
  onOptimisticSave: (nextMix: Mix) => void;
  onSaveAcknowledged: (optimisticMix: Mix, saved: Mix[]) => void;
  saveMixes: (mixes: Mix[]) => Promise<Mix[]>;
}

/**
 * Inline "Already made (lbs)" + optional "Made today (lbs)" fields for the
 * Mixes plan card. "Already made" is the carry-in (pre-made from prior run);
 * "Made today" is the actual production for the current make-day (Feature B2).
 *
 * When "Made today" is entered and > fresh needed, the overproduction is
 * deducted from inventory and the excess is auto-carried as "Already made"
 * for the next run. If left blank, fresh-needed = total needed.
 */
export function MixAlreadyMadeInput({
  mix,
  onOptimisticSave,
  onSaveAcknowledged,
  saveMixes,
}: Props) {
  const [alreadyVal, setAlreadyVal] = useState(mix.amountAlreadyMade);
  const [actualVal, setActualVal] = useState(mix.amountActualMade ?? 0);
  const alreadyFailedRef = useRef<number | null>(null);
  const actualFailedRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const lastAcknowledgedRef = useRef<Mix | null>(null);

  useEffect(() => {
    if (alreadyFailedRef.current === null) {
      setAlreadyVal(mix.amountAlreadyMade);
    }
  }, [mix.amountAlreadyMade]);

  useEffect(() => {
    if (actualFailedRef.current === null) {
      setActualVal(mix.amountActualMade ?? 0);
    }
  }, [mix.amountActualMade]);

  async function saveField(field: "already" | "actual", value: number) {
    if (savingRef.current) return;
    // A successful response can precede the parent's next render. Only use
    // our own newer acknowledgement here; never rebase a rejected peer edit.
    const acknowledged = lastAcknowledgedRef.current;
    const currentStamp = Date.parse(mix.updatedAt ?? "");
    const acknowledgedStamp = Date.parse(acknowledged?.updatedAt ?? "");
    const base = acknowledged?.id === mix.id && Number.isFinite(acknowledgedStamp)
      && (!Number.isFinite(currentStamp) || acknowledgedStamp > currentStamp)
      ? acknowledged : mix;
    const nextMix = {
      ...base,
      ...(field === "already" ? { amountAlreadyMade: value } : { amountActualMade: value }),
    };
    savingRef.current = true;
    setSaving(true);
    onOptimisticSave(nextMix);
    try {
      const saved = await saveMixes([nextMix]);
      lastAcknowledgedRef.current = saved.find((item) => item.id === nextMix.id) ?? null;
      onSaveAcknowledged(nextMix, saved);
    } catch (error) {
      if (field === "already") {
        alreadyFailedRef.current = value;
        setAlreadyVal(value);
      } else {
        actualFailedRef.current = value;
        setActualVal(value);
      }
      toast({
        variant: "destructive",
        title: field === "already" ? "Couldn't save already made amount" : "Couldn't save made today amount",
        description: error instanceof StaleMixSnapshotError
          ? "Another device changed this mix. Your amount is still shown; review the current plan before retrying."
          : "Please check your connection and try again.",
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="space-y-1 mb-1.5">
      <span className="sr-only" role="status">{saving ? "Saving mix amount" : ""}</span>
      <div className="flex items-center gap-2 text-xs">
        <span className="text-emerald-400/70 whitespace-nowrap">Already made:</span>
        <input
          type="number"
          min={0}
          step={0.1}
          value={alreadyVal}
          aria-label="Already made"
          readOnly={saving}
          aria-busy={saving}
          onChange={(e) => setAlreadyVal(Math.max(0, Number(e.target.value) || 0))}
          onBlur={async () => {
            const isRetry = alreadyFailedRef.current === alreadyVal;
            if (alreadyVal === mix.amountAlreadyMade && !isRetry) return;
            alreadyFailedRef.current = null;
            await saveField("already", alreadyVal);
          }}
          className="w-20 rounded border border-emerald-700/50 bg-emerald-950/60 px-1.5 py-0.5 text-xs text-emerald-100 tabular-nums focus:outline-none focus:ring-1 focus:ring-emerald-500"
        />
        <span className="text-emerald-400/70">lbs</span>
      </div>
      <div className="flex items-center gap-2 text-xs">
        <span className="text-emerald-400/70 whitespace-nowrap">Made today:</span>
        <input
          type="number"
          min={0}
          step={0.1}
          value={actualVal || ""}
          aria-label="Made today"
          readOnly={saving}
          aria-busy={saving}
          placeholder="plan"
          onChange={(e) => setActualVal(Math.max(0, Number(e.target.value) || 0))}
          onBlur={async () => {
            const isRetry = actualFailedRef.current === actualVal;
            if (actualVal === (mix.amountActualMade ?? 0) && !isRetry) return;
            actualFailedRef.current = null;
            await saveField("actual", actualVal);
            // Note: saveField saves amountAlreadyMade; this saves amountActualMade via the spread
          }}
          className="w-20 rounded border border-amber-700/50 bg-amber-950/60 px-1.5 py-0.5 text-xs text-amber-100 tabular-nums focus:outline-none focus:ring-1 focus:ring-amber-500"
        />
        <span className="text-emerald-400/70">lbs</span>
        {actualVal > 0 && (
          <span className="text-[10px] text-amber-400/80">optional — leave blank to use plan</span>
        )}
      </div>
    </div>
  );
}
