import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MapCoverage } from "@/components/marina-map/map-coverage";

describe("map coverage presentation", () => {
  it.each([[12, 0, "12 of 12 mapped"], [10, 2, "10 of 12 mapped"], [0, 3, "0 of 3 mapped"], [0, 0, "0 of 0 mapped"]] as const)(
    "shows %i mapped and %i unmapped without hiding inventory",
    (mappedCount, unmappedCount, label) => {
      const markup = renderToStaticMarkup(createElement(MapCoverage, { mappedCount, unmappedCount }));
      expect(markup).toContain(label);
      if (unmappedCount > 0) {
        expect(markup).toContain(`${unmappedCount} awaiting geometry`);
        expect(markup).toContain('class="map-coverage-pending"');
      } else {
        expect(markup).not.toContain("awaiting geometry");
        expect(markup).not.toContain("map-coverage-pending");
      }
    },
  );
});
