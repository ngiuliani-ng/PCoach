// Le icone dell'app (ADR 0108): un disegno solo, su una griglia di 24, a tratto uniforme, con le punte e gli angoli vivi.
// Ne serve una nuova? Si disegna qui, con lo stesso tratto: nessun'altra libreria e nessun SVG nelle pagine.
import { h, type FunctionalComponent } from "vue";

type IconProps = { size?: number | string };

/** `d`: i tratti. Un cerchio si scrive [cx, cy, r]. */
function icon(d: string, ...circles: [number, number, number][]): FunctionalComponent<IconProps> {
  const draw: FunctionalComponent<IconProps> = ({ size = 20 }) =>
    h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "square" }, [
      ...circles.map(([cx, cy, r]) => h("circle", { cx, cy, r })), ...(d ? [h("path", { d })] : [])
    ]);
  draw.props = ["size"];
  return draw;
}

// ---------- Sport ----------
export const Shoe = icon("M3 17.500V9c1.5 1.2 3.5 1 4.5-.8L9 6l3 4.500c2 2.3 4.5 3 7 3.5 1.6.4 2 1.6 2 3.500zM12 11l-2 1.500M14.5 13l-1.8 1.6");
export const Bike = icon("M5.5 16l4-8h6l3 8M9.5 8l3.5 8H5.500M13 16l3-7M8 6h3M15 5h2.5", [5.5, 16, 3.7], [18.5, 16, 3.7]);
export const Waves = icon("M2 9c2 0 2-2 4.7-2s2.7 2 5.3 2 2.6-2 5.3-2S20 9 22 9M2 16c2 0 2-2 4.7-2s2.7 2 5.3 2 2.6-2 5.3-2 2.7 2 4.7 2");
export const Barbell = icon("M7 6v12M17 6v12M3.5 9v6M20.5 9v6M7 12h10");
/** Uno sport che non si riconosce. */
export const Runner = icon("M12.500 9L11 14l3 3v4M11 14l-3 7M8 12l4.500-3L16 12", [13, 4.5, 2]);

// ---------- Pagine ----------
/** La Squadra. */
export const Rows = icon("M4 6h16M4 12h11M4 18h7");
/** La Settimana. */
export const Bars = icon("M3 20v-6h4v6M7 20V5h5v15M12 20v-5h4v5M16 20v-9h5v9M2 20h20");
/** Il Percorso, e una gara. */
export const Flag = icon("M4 20V4l11 3.500L4 11M10 20h10");
/** La Scheda. */
export const Sheet = icon("M5 4h14v16H5zM9 9h6M9 13h6");
export const Clock = icon("M12 7v5l3.500 2", [12, 12, 9.5]);
export const UserRound = icon("M4 21c0-4.500 3.500-7 8-7s8 2.500 8 7", [12, 8, 4]);
export const UserPlus = icon("M3 20c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6", [10, 8, 4]);
export const Sliders = icon("M3 7h9M18 7h3M3 17h3M12 17h9", [15, 7, 3], [9, 17, 3]);
export const MessageSquare = icon("M4 5h16v11H11l-5 4v-4H4z");

// ---------- Direzioni ----------
export const ChevronDown = icon("M5 9l7 7 7-7");
export const ChevronLeft = icon("M15 5l-7 7 7 7");
export const ChevronRight = icon("M9 5l7 7-7 7");
export const ArrowLeft = icon("M21 12H5M11 6l-6 6 6 6");
export const ArrowRight = icon("M3 12h16M13 6l6 6-6 6");

// ---------- Stati ----------
export const Check = icon("M4 12.500l5 5L20 6.5");
export const Info = icon("M12 11v6M12 7v.6", [12, 12, 9.5]);
/** Non funziona, o non va bene: sempre in rosso. */
export const TriangleAlert = icon("M12 3.500L21.5 20.500h-19zM12 10v5M12 17.400v.6");
/** Da sapere prima di andare avanti. */
export const CircleAlert = icon("M12 7v6M12 16.400v.6", [12, 12, 9.5]);
export const LoaderCircle = icon("M12 3a9 9 0 1 1-9 9");
export const Lock = icon("M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3");
/** Senza rete. */
export const CloudOff = icon("M3 3l18 18M7 18h9M5 10a5 5 0 0 0 1 8M10 6a5.500 5.500 0 0 1 7.500 4A4 4 0 0 1 20 16");

// ---------- Comandi ----------
export const Plus = icon("M12 5v14M5 12h14");
export const Minus = icon("M5 12h14");
export const X = icon("M5 5l14 14M19 5L5 19");
export const Copy = icon("M8 8h12v12H8zM16 8V4H4v12h4");
export const Duplicate = icon("M4 4h11v11H4zM19 9v11H8");
export const Share = icon("M12 15V4M7 8l5-5 5 5M8 11H5v10h14V11h-3");
export const Pencil = icon("M5 19l1-4L16.500 4.500l3 3L9 18zM14 7l3 3");
export const Undo = icon("M9 5L4 10l5 5M5 10h15v9H9");
export const Repeat = icon("M17 3l4 4-4 4M20 7H4v4M7 21l-4-4 4-4M4 17h16v-4");
