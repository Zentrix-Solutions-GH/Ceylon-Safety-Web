// S-109: AC7 — /courses must be covered by the WhatsApp floating button
//
// S-108 removed the path-based allowlist from WhatsAppButton: the button now renders
// on ALL (public) pages unconditionally (commit 74e2c4c). There is therefore no
// programmatic allowlist array to assert against; /courses is covered by default.
//
// This test verifies the structural guarantee: WhatsAppButtonServer is mounted in
// the (public) layout, which means every route under app/(public)/ — including
// /courses — will render the button when a whatsapp_number is configured.

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import path from "path";

const PUBLIC_LAYOUT = path.resolve(
  __dirname,
  "../../../app/(public)/layout.tsx"
);

describe("AC7: WhatsApp button on /courses", () => {
  it("WhatsAppButtonServer is imported in the (public) layout", () => {
    const src = readFileSync(PUBLIC_LAYOUT, "utf8");
    // The server component must be imported (it renders on all public pages)
    expect(src).toMatch(/WhatsAppButtonServer/);
  });

  it("WhatsAppButtonServer is rendered (JSX usage) in the (public) layout", () => {
    const src = readFileSync(PUBLIC_LAYOUT, "utf8");
    // Must appear as JSX, not just imported
    expect(src).toMatch(/<WhatsAppButtonServer/);
  });

  it("No path-based allowlist excludes /courses (button shows on all public pages)", () => {
    // S-108 (commit 74e2c4c) removed the path allowlist entirely.
    // Confirm WhatsAppButton itself has no allowedPaths / ALLOWED_PATHS constant
    // that could exclude /courses.
    const btnSrc = readFileSync(
      path.resolve(__dirname, "../../../components/shared/WhatsAppButton.tsx"),
      "utf8"
    );
    expect(btnSrc).not.toMatch(/allowedPaths|ALLOWED_PATHS|pathname.*courses/i);
  });
});
