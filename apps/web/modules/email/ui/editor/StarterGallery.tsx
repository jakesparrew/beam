/**
 * The starting points of a new newsletter as a small gallery: Blank, Monthly newsletter, Event
 * announcement and Offer (`@beam/core/email` starters), each with a schematic thumbnail drawn from
 * its blocks (plain shapes, no images). Two uses: radio cards in the "new campaign" form (`name`),
 * and buttons in the builder's empty email (`onPick`, without Blank). No state: it renders on the
 * server and in the builder alike.
 */
import { cn } from "@beam/ui";
import {
  STARTER_KEYS,
  starterOutline,
  type BlockType,
  type StarterKey,
} from "@beam/core/email";
import { lab, type EditorLabels } from "./shared";

const bar = "rounded-full bg-[#212842]/15";

/** One block of a starter as a plain shape, roughly as it sits in the email. */
function Shape({ type }: { type: BlockType }) {
  switch (type) {
    case "heading":
      return <div className="mx-auto h-2 w-3/5 rounded-full bg-[#212842]/70" />;
    case "text":
      return (
        <div className="grid gap-1">
          <div className={cn(bar, "h-1 w-full")} />
          <div className={cn(bar, "h-1 w-4/5")} />
        </div>
      );
    case "image":
      return <div className="h-7 rounded-sm bg-[#212842]/10" />;
    case "button":
      return <div className="mx-auto h-2.5 w-2/5 rounded-full bg-[#212842]" />;
    case "upcoming":
      return (
        <div className="grid gap-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-1.5">
              <div className={cn(bar, "h-1 flex-1")} />
              <div className="h-1.5 w-5 rounded-full bg-[#212842]/60" />
            </div>
          ))}
        </div>
      );
    case "promotion":
      return (
        <div className="mx-auto h-3.5 w-1/2 rounded-sm border border-dashed border-[#c9973a]" />
      );
    default:
      // A card: product, event, webinar.
      return (
        <div className="grid justify-items-center gap-1 rounded-sm border border-[#212842]/15 p-1">
          <div className={cn(bar, "h-1 w-3/4")} />
          <div className="h-1.5 w-1/3 rounded-full bg-[#212842]/60" />
        </div>
      );
  }
}

function Thumb({ starter }: { starter: StarterKey }) {
  const outline = starterOutline(starter);
  return (
    <div
      className="grid h-36 w-full content-start gap-1.5 overflow-hidden rounded-lg border bg-white p-2.5"
      aria-hidden="true"
    >
      {/* BEAM's header band and gold line, as every email has them. */}
      <div className="-mx-2.5 -mt-2.5 mb-0.5">
        <div className="h-3 bg-black" />
        <div className="h-0.5 bg-[#c9973a]" />
      </div>
      {outline.length ? (
        outline.map((type, i) => <Shape key={i} type={type} />)
      ) : (
        <div className="mt-3 grid h-16 place-items-center rounded-sm border border-dashed border-[#212842]/20 text-lg leading-none text-[#212842]/40">
          +
        </div>
      )}
    </div>
  );
}

export type StarterGalleryProps = {
  labels: EditorLabels;
  className?: string;
} & (
  | {
      /** Radio cards of a form, submitted under `name`. */
      name: string;
      defaultValue?: StarterKey;
      onPick?: never;
      disabled?: never;
    }
  | {
      /** Buttons: a press starts the email from that starter. */
      onPick: (starter: StarterKey) => void;
      disabled?: boolean;
      name?: never;
      defaultValue?: never;
    }
);

export function StarterGallery(props: StarterGalleryProps) {
  const { labels } = props;
  const keys = props.onPick
    ? STARTER_KEYS.filter((k) => k !== "blank")
    : STARTER_KEYS;
  const card =
    "grid w-full gap-2 rounded-xl border bg-card p-2 text-left font-sans text-foreground transition-colors hover:border-foreground/40";
  const text = (key: StarterKey) => (
    <span className="grid gap-0.5 px-0.5">
      <span className="text-sm font-medium">
        {lab(labels, `starter_${key}`)}
      </span>
      <span className="text-xs leading-snug text-muted-foreground">
        {lab(labels, `starter_${key}_help`)}
      </span>
    </span>
  );
  return (
    <div className={cn("@container w-full", props.className)}>
      <fieldset className="grid gap-2" data-testid="starter-gallery">
        <legend className="mb-2 text-[0.6875rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
          {lab(labels, "starters_title")}
        </legend>
        {/* As many in a row as the space allows: the form, the desktop email and the mobile email differ. */}
        <div
          className={cn(
            "grid gap-2",
            keys.length === 4
              ? "grid-cols-2 @lg:grid-cols-4"
              : "grid-cols-1 @xs:grid-cols-2 @md:grid-cols-3",
          )}
        >
          {keys.map((key) =>
            props.onPick ? (
              <button
                key={key}
                type="button"
                disabled={props.disabled}
                onClick={() => props.onPick(key)}
                className={cn(
                  card,
                  "disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                )}
                data-starter={key}
              >
                <Thumb starter={key} />
                {text(key)}
              </button>
            ) : (
              <label
                key={key}
                className={cn(
                  card,
                  "cursor-pointer has-[:checked]:border-[#c9973a] has-[:checked]:ring-1 has-[:checked]:ring-[#c9973a] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                )}
                data-starter={key}
              >
                <input
                  type="radio"
                  name={props.name}
                  value={key}
                  defaultChecked={key === (props.defaultValue ?? "blank")}
                  className="sr-only"
                />
                <Thumb starter={key} />
                {text(key)}
              </label>
            ),
          )}
        </div>
      </fieldset>
    </div>
  );
}
