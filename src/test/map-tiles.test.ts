import { describe, expect, it } from "vitest";
import source from "@/components/vyzun/VibeMap.tsx?raw";

describe("Campus Map tiles", () => {
  it("uses only OpenStreetMap Standard tiles with the OpenStreetMap credit", () => {
    expect(source).toContain("https://tile.openstreetmap.org/{z}/{x}/{y}.png");
    expect(source).toContain("OpenStreetMap</a> contributors");
    expect(source).not.toMatch(/openfreemap|maplibre|cartocdn|openmaptiles/i);
    expect(source.match(/L\.tileLayer\(/g)).toHaveLength(1);
  });
});
