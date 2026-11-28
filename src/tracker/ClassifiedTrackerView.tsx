// The parcel tracker of a flight with the government drone. Same data as the normal tracker,
// but a dark "classified file" theme with redaction bars and a different voice.
import { Suspense, useState, type CSSProperties, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { TrackerPayload } from "../api/contract";
import { classifiedTrackerCopy as C } from "../copy/templates";
import { positionAt } from "../engine";
import Icon from "../ui/Icon";
import Pigeon from "../ui/Pigeon";
import { Redacted } from "../ui/Redacted";
import { Meter, cx } from "../ui/kit";
import { clockText, dayText, durText } from "../ui/time";
import type { Milestone } from "./milestones";
import {
  MapBoundary,
  MultiFlightMap,
  iconOf,
  type TrackerModel,
} from "./model";

const PAGE_STYLE: CSSProperties = {
  backgroundColor: "#15122b",
  backgroundImage:
    "repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0 1px, transparent 1px 3px), radial-gradient(ellipse at top, rgba(95,211,160,0.10), transparent 60%)",
};

const PANEL =
  "rounded-2xl border-2 border-paper/20 bg-[#1f1a3d] shadow-[4px_4px_0_0_#000]";
/** A thin light outline, so the dark drone sprite shows on the dark page. */
const GLOW =
  "inline-block [filter:drop-shadow(0_0_1px_#fff8ec)_drop-shadow(0_0_3px_rgba(95,211,160,0.55))]";
/** The satellite feed: the normal map in night vision. */
const NIGHT_VISION: CSSProperties = {
  filter:
    "grayscale(1) sepia(1) hue-rotate(75deg) saturate(2.2) brightness(0.75) contrast(1.15)",
};
const LABEL =
  "font-mono text-[11px] font-bold tracking-widest text-paper/50 uppercase";

type HeadKey = keyof typeof C.headline;

function headKey(m: TrackerModel, now: number): HeadKey {
  if (m.ended)
    return m.end.how === "lost"
      ? "lost"
      : m.end.how === "intercepted"
        ? "intercepted"
        : "delivered";
  const st = positionAt(m.f, now, null).state;
  return st === "waiting" || st === "stalled" || st === "detour"
    ? st
    : "flying";
}

const HEAD_TONE: Record<HeadKey, string> = {
  waiting: "text-paper/80",
  flying: "text-mint",
  stalled: "text-sun",
  detour: "text-lilac",
  delivered: "text-mint",
  lost: "text-coral",
  intercepted: "text-lilac",
};

/** The tracking number with the middle blacked out. The QR code still holds the real link. */
function ClassifiedCode({ code }: { code: string }) {
  return (
    <p className="flex items-center gap-1 font-mono text-lg font-bold text-paper">
      {code.slice(0, 3)}
      <Redacted text={code.slice(3, 9)} min={6} max={6} />
      {code.slice(9)}
    </p>
  );
}

/** The milestone label in the classified voice. Every second town is blacked out, so the log looks censored but still useful. */
function labelOf(
  m: Milestone,
  passingIndex: number,
  fromLabel: string | null,
): ReactNode {
  switch (m.kind) {
    case "collected":
      return fromLabel ? (
        <>
          {C.collected} <Redacted text={fromLabel} />
        </>
      ) : (
        C.collectedNoFrom
      );
    case "departed":
      return C.departed;
    case "passing": {
      const town = m.label.replace(/^Spotted over /, "");
      return (
        <>
          {C.passing} {passingIndex % 2 === 1 ? <Redacted text={town} /> : town}
        </>
      );
    }
    case "out_for_delivery":
      return C.outForDelivery;
    case "end":
      return m.event === "delivered" ? C.delivered : m.label;
    default:
      return m.label;
  }
}

export default function ClassifiedTrackerView({
  data,
  now,
  model,
}: {
  data: TrackerPayload;
  now: number;
  model: TrackerModel;
}) {
  const {
    eta,
    progress,
    flying,
    remainingKm,
    swapShown,
    recs,
    url,
    code,
    list,
    f,
  } = model;
  const [showMap, setShowMap] = useState(false);
  const key = headKey(model, now);

  // The chronological index of each 'passing' milestone, so the redaction of a town does not move when new milestones arrive.
  const passingIdx = new Map<Milestone, number>();
  let n = 0;
  for (const m of [...list].reverse())
    if (m.kind === "passing") passingIdx.set(m, n++);

  return (
    <div
      className="min-h-full text-paper"
      style={PAGE_STYLE}
      data-theme="classified"
    >
      <header className="border-b-2 border-black bg-black/60">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3">
          <span className={GLOW}>
            <Pigeon drone size={40} flying />
          </span>
          <div className="min-w-0 leading-tight">
            <p className="flex flex-wrap items-center gap-x-2 font-display text-lg font-bold">
              {C.brand}{" "}
              <Redacted text={C.brandTail} min={7} max={7} peek="shh" />
            </p>
            <p className="font-mono text-[11px] font-bold tracking-widest text-paper/60 uppercase">
              {C.tagline}
            </p>
          </div>
          <span className="ml-auto hidden rotate-[-4deg] rounded-sm border-2 border-coral px-2 py-0.5 font-mono text-xs font-bold tracking-widest text-coral sm:inline-block">
            {C.stamp}
          </span>
        </div>
      </header>

      <main className="mx-auto grid max-w-4xl gap-6 px-4 py-6 md:grid-cols-[1fr_260px]">
        <div className="min-w-0 space-y-5">
          <div>
            <p className={LABEL}>{C.numberLabel}</p>
            <ClassifiedCode code={code} />
          </div>

          <section className={cx(PANEL, "relative overflow-hidden")}>
            <span
              aria-hidden
              className="pointer-events-none absolute top-3 right-3 rotate-[8deg] rounded-sm border-2 border-coral/80 px-2 font-mono text-[11px] font-bold tracking-widest text-coral/80 sm:top-4 sm:right-5"
            >
              {C.stamp}
            </span>
            <div className="border-b-2 border-paper/15 bg-black/40 px-5 py-4 pr-28">
              <p
                className={cx(
                  "font-mono text-2xl font-bold md:text-3xl",
                  HEAD_TONE[key],
                )}
                data-testid="status"
              >
                {C.headline[key]}
                <span aria-hidden className="ml-1 animate-blink">
                  ▍
                </span>
              </p>
            </div>
            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-2 font-mono text-sm font-semibold">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Icon name="pin" size={16} />{" "}
                  <Redacted text={data.fromLabel} />
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <Redacted text={data.toLabel} />{" "}
                  <Icon name="home" size={16} />
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Delivery progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
              >
                <Meter
                  value={progress}
                  tone="mint"
                  rider={
                    <span className={GLOW}>
                      <Pigeon drone size={34} flying={flying} />
                    </span>
                  }
                  className="mx-3 !h-5 !border-paper/40 !bg-black/50"
                />
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <div>
                  <p className={LABEL}>{C.etaLabel}</p>
                  <p className="font-mono text-lg font-bold tabular-nums">
                    {eta
                      ? `${dayText(eta.etaMs)} ${clockText(eta.etaMs)}`
                      : "—"}
                  </p>
                  {eta && (
                    <p className="text-xs italic text-paper/50">{C.etaNote}</p>
                  )}
                </div>
                <div>
                  <p className={LABEL}>{C.distanceLabel}</p>
                  <p className="font-mono text-lg font-bold tabular-nums">
                    {remainingKm} km
                  </p>
                  <p className="text-xs text-paper/50">
                    {Math.round(progress * 100)}% of the route
                  </p>
                </div>
                <div>
                  <p className={LABEL}>{C.courierLabel}</p>
                  <p className="font-mono text-lg font-bold">
                    {C.courierName(data.pigeon?.name ?? null)}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-paper/50">
                    {C.clearance}{" "}
                    <Redacted text="xx" min={2} max={2} peek="?" />
                  </p>
                </div>
              </div>
              {eta && (
                <p className="font-mono text-xs text-paper/50">
                  {C.toGo(durText((eta.etaMs - now) / 60000))}
                </p>
              )}
              <p className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-paper/50">
                <Icon name="envelope" size={14} /> {C.contents}{" "}
                <Redacted text="one scroll" /> {C.contentsTail}
              </p>
            </div>
          </section>

          {swapShown && data.swap && (
            <p className="flex items-center gap-2 rounded-2xl border-2 border-paper/20 bg-lilac/20 px-4 py-2 font-mono text-sm font-semibold">
              <Icon name="swap" size={18} /> Swapped scrolls with another
              courier near <Redacted text={data.swap.nearLabel} />
            </p>
          )}

          <div>
            <button
              type="button"
              onClick={() => setShowMap((s) => !s)}
              className={cx(
                "inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 font-mono text-sm font-bold transition-colors",
                showMap
                  ? "border-mint bg-mint text-ink"
                  : "border-mint/60 text-mint hover:bg-mint/10",
              )}
            >
              <Icon name="map" size={16} /> {showMap ? C.mapHide : C.mapShow}
            </button>
          </div>
          {showMap && (
            <section className={cx(PANEL, "overflow-hidden")}>
              <div className="relative h-80">
                <span
                  aria-hidden
                  className="pointer-events-none absolute top-2 left-2 z-10 flex items-center gap-1 rounded-sm bg-black/70 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-widest text-coral"
                >
                  <span className="animate-blink">●</span> REC · SAT-7
                </span>
                <div className="h-full" style={NIGHT_VISION}>
                  <MapBoundary
                    fallback={
                      <p className="p-3 font-mono text-sm text-paper/60">
                        {C.mapFailed}
                      </p>
                    }
                  >
                    <Suspense
                      fallback={
                        <p className="p-3 font-mono text-sm text-paper/60">
                          {C.mapLoading}
                        </p>
                      }
                    >
                      <MultiFlightMap
                        flights={recs}
                        selectedFlightId={f.id}
                        hideFlightPanel
                      />
                    </Suspense>
                  </MapBoundary>
                </div>
              </div>
            </section>
          )}

          <section>
            <h2 className="mb-3 font-mono text-lg font-bold tracking-wide uppercase">
              {C.logTitle}
            </h2>
            <ol className="space-y-0" aria-label="Milestones">
              {list.map((m, i) => {
                const warn =
                  m.kind === "event" ||
                  (m.kind === "end" && m.event === "lost");
                return (
                  <li
                    key={`${m.atMs}-${m.kind}-${i}`}
                    className="relative flex gap-3 pb-4"
                  >
                    {i < list.length - 1 && (
                      <span className="absolute top-8 left-[15px] h-[calc(100%-1.5rem)] w-0.5 bg-paper/15" />
                    )}
                    <span
                      className={cx(
                        "grid size-8 shrink-0 place-items-center rounded-full border-2 text-sm",
                        warn
                          ? "border-coral bg-coral/20 text-coral"
                          : i === 0
                            ? "border-mint bg-mint/20 text-mint"
                            : "border-paper/30 bg-black/40 text-paper/70",
                      )}
                    >
                      <Icon name={iconOf(m)} size={15} stroke={2.2} />
                    </span>
                    <div className="min-w-0 pt-1">
                      <p
                        className={cx(
                          "font-mono text-sm font-semibold leading-tight",
                          warn && "text-coral",
                        )}
                      >
                        {labelOf(m, passingIdx.get(m) ?? 0, data.fromLabel)}
                      </p>
                      <p className="font-mono text-xs text-paper/50 tabular-nums">
                        {dayText(m.atMs)} {clockText(m.atMs)}
                      </p>
                    </div>
                  </li>
                );
              })}
              {list.length === 0 && (
                <li className="font-mono text-sm text-paper/60">
                  {C.logEmpty}
                </li>
              )}
            </ol>
          </section>
        </div>

        <aside className="space-y-4">
          <section className={cx(PANEL, "p-4 text-center")}>
            <p className="font-mono text-sm font-bold tracking-wide uppercase">
              {C.qrTitle}
            </p>
            <div className="mx-auto mt-3 w-fit rounded-xl border-2 border-paper/30 bg-paper p-3">
              <QRCodeSVG
                value={url}
                size={150}
                fgColor="#15122b"
                bgColor="#fff8ec"
              />
            </div>
          </section>
          <section className={cx(PANEL, "p-4 text-sm")}>
            <p className="font-mono text-sm font-bold tracking-wide uppercase">
              {C.smallPrintTitle}
            </p>
            <p className="mt-1 text-paper/60">{C.smallPrint}</p>
          </section>
        </aside>
      </main>
    </div>
  );
}
