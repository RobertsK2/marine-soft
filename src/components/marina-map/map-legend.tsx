import type { MapDisplayStatus } from "@/domain/marina-map/types";

const ITEMS: { label: string; status: MapDisplayStatus }[] = [
  { label: "Available", status: "available" },
  { label: "Reserved", status: "reserved" },
  { label: "Occupied", status: "occupied" },
  { label: "Unavailable", status: "unavailable" },
];

export function MapLegend() {
  return (
    <ul className="map-legend" aria-label="Map status legend">
      {ITEMS.map((item) => (
        <li key={item.status}>
          <span className={`map-legend-swatch map-legend-${item.status}`} aria-hidden="true" />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
